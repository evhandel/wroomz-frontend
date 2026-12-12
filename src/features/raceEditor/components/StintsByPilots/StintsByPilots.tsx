import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { SectionHeader } from '../common/styles';
import { SectionWrapper } from './StintsByPilots.styles';
import { OPTIONAL_STINTS_COUNT } from './StintsByPilots.constants';
import { ActiveCell, NavDirection } from './StintsByPilots.types';
import StintRow from './StintRow';
import {
    TableContainer,
    Table,
    TableRow,
    TableHead,
    TableCell,
    TableBody,
    Tooltip,
    FormControlLabel,
    Switch,
    Button,
    Stack,
    Typography,
} from '@mui/material';
import { Link } from 'react-router-dom';
import {
    useLivePublication,
    useRaceEditorStore,
    useRaceEditorStoreApi,
} from '../../store/RaceEditorStoreProvider';
import { downloadText } from '../../utils/downloadFile';
import { formatLiveLogAsText, LIVE_LOG_TEXT_FILENAME } from '../../utils/formatLiveLog';
import { sameCell, type EditorCell } from '../../../live/projection';

const StintsByPilots = () => {
    const teams = useRaceEditorStore((s) => s.teams);
    const stintsQuantity = useRaceEditorStore((s) => Number(s.settingsData.minStintsQuantity));
    const kartHasFixedNumber = useRaceEditorStore((s) => s.settingsData.kartHasFixedNumber ?? true);
    const liveMode = useRaceEditorStore((s) => s.liveMode);
    const setLiveMode = useRaceEditorStore((s) => s.setLiveMode);
    const liveLog = useRaceEditorStore((s) => s.liveLog);
    const clearLiveLog = useRaceEditorStore((s) => s.clearLiveLog);
    const storedStints = useRaceEditorStore((s) => s.stintsByPilots);
    const store = useRaceEditorStoreApi();
    const publication = useLivePublication();

    const wrapperRef = useRef<HTMLDivElement>(null);
    const [active, setActive] = useState<ActiveCell | null>(null);
    const activeRef = useRef<(ActiveCell & { initial?: EditorCell }) | null>(null);

    const editorRows = publication.available
        ? Math.max(
              0,
              ...teams.map(({ name }) => {
                  const cells = storedStints[name] ?? [];
                  const last = [...cells].reverse().findIndex((cell) => cell?.pilot || cell?.kart);
                  return last < 0 ? 0 : cells.length - last;
              })
          )
        : 0;
    const totalStints = Math.max((stintsQuantity || 0) + OPTIONAL_STINTS_COUNT, editorRows);
    const stints = Array.from({ length: totalStints }, (_, i) => i + 1);

    const focusCell = useCallback((team: string, stintIndex: number) => {
        const el = wrapperRef.current?.querySelector<HTMLElement>(
            `[data-team="${CSS.escape(team)}"][data-stint="${stintIndex}"]`
        );
        el?.focus();
    }, []);

    const finishActive = useCallback(() => {
        const previous = activeRef.current;
        if (!previous) return;
        activeRef.current = null;
        const state = store.getState();
        const { team, stintIndex, initial } = previous;
        const changed = !sameCell(initial, state.stintsByPilots[team]?.[stintIndex]);
        state.finishStintCell(team, stintIndex, changed);
        if (state.liveMode && (changed || !publication.available))
            state.recordChangeover(team, stintIndex);
        setActive(null);
    }, [publication.available, store]);

    const onActivate = useCallback(
        (team: string, stintIndex: number) => {
            if (activeRef.current?.team === team && activeRef.current.stintIndex === stintIndex)
                return;
            finishActive();
            const initial = store.getState().stintsByPilots[team]?.[stintIndex];
            activeRef.current = { team, stintIndex, initial };
            setActive({ team, stintIndex });
        },
        [finishActive, store]
    );

    const onClose = useCallback(() => {
        const prev = activeRef.current;
        flushSync(finishActive);
        if (prev) focusCell(prev.team, prev.stintIndex);
    }, [finishActive, focusCell]);

    const onNavigate = useCallback(
        (direction: NavDirection, team: string, stintIndex: number) => {
            const teamNames = teams.map((t) => t.name);
            const col = teamNames.indexOf(team);
            if (col === -1) return;
            let nextCol = col;
            let nextStint = stintIndex;
            if (direction === 'up') nextStint = Math.max(0, stintIndex - 1);
            else if (direction === 'down') nextStint = Math.min(totalStints - 1, stintIndex + 1);
            else if (direction === 'left') nextCol = Math.max(0, col - 1);
            else if (direction === 'right') nextCol = Math.min(teamNames.length - 1, col + 1);
            focusCell(teamNames[nextCol], nextStint);
        },
        [teams, totalStints, focusCell]
    );

    useEffect(() => {
        if (!active) return;
        const onOutside = (e: Event) => {
            const target = e.target as Element | null;
            if (!target) return;
            // Keep open when interacting with the pilot dropdown (portal-rendered).
            if (target.closest('.MuiPopover-root, .MuiMenu-root, .MuiModal-root')) return;
            // Keep open only when clicking inside the active cell's editor itself;
            // any other click (other cells, table chrome, outside) deactivates.
            const editor = wrapperRef.current?.querySelector('[data-active-editor="true"]');
            if (editor?.contains(target)) return;
            finishActive();
        };
        document.addEventListener('mousedown', onOutside);
        document.addEventListener('focusin', onOutside);
        return () => {
            document.removeEventListener('mousedown', onOutside);
            document.removeEventListener('focusin', onOutside);
        };
    }, [active, finishActive]);

    const prevLogLenRef = useRef(liveLog.length);
    useEffect(() => {
        if (liveMode && liveLog.length > prevLogLenRef.current) {
            downloadText(LIVE_LOG_TEXT_FILENAME, formatLiveLogAsText(liveLog));
        }
        prevLogLenRef.current = liveLog.length;
    }, [liveLog, liveMode]);

    return (
        <SectionWrapper ref={wrapperRef}>
            <SectionHeader>Stints by Pilots</SectionHeader>
            <Stack direction='row' spacing={2} alignItems='center' sx={{ mb: 1 }}>
                <FormControlLabel
                    control={
                        <Switch
                            checked={liveMode}
                            onChange={(e) => setLiveMode(e.target.checked)}
                        />
                    }
                    label='Live mode'
                />
                {liveMode && liveLog.length > 0 && (
                    <>
                        <Button
                            size='small'
                            variant='outlined'
                            onClick={() =>
                                downloadText(LIVE_LOG_TEXT_FILENAME, formatLiveLogAsText(liveLog))
                            }
                        >
                            Download log
                        </Button>
                        <Button size='small' color='error' onClick={() => clearLiveLog()}>
                            Clear
                        </Button>
                    </>
                )}
            </Stack>
            {publication.available ? (
                <Stack
                    direction='row'
                    alignItems='center'
                    spacing={1}
                    sx={{ mb: 1, flexWrap: 'wrap' }}
                >
                    {publication.message && (
                        <Typography role='status' variant='body2'>
                            {publication.message}
                        </Typography>
                    )}
                    {publication.retryable && (
                        <Button size='small' onClick={publication.retry}>
                            Retry
                        </Button>
                    )}
                    <Button component={Link} to='/live' target='_blank' rel='noopener' size='small'>
                        Open live table
                    </Button>
                    {publication.storageFailed && (
                        <Typography role='alert' variant='body2' color='warning.dark'>
                            Browser recovery is unavailable. Queued updates are stored in this tab’s
                            memory.
                        </Typography>
                    )}
                </Stack>
            ) : (
                <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>
                    Save and open the race editor to publish the live table.
                </Typography>
            )}
            {teams.length > 0 && (
                <TableContainer>
                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableCell>
                                    <b>Stint No</b>
                                </TableCell>
                                {teams.map((team) => {
                                    const fullText = team.teamLabel || team.pilots.join(', ');
                                    const shortText =
                                        fullText.length > 5 ? fullText.slice(0, 5) + '…' : fullText;
                                    return (
                                        <TableCell key={team.name}>
                                            <Tooltip title={fullText} arrow>
                                                <span>
                                                    <b>{team.name}</b>
                                                    <div
                                                        style={{
                                                            fontSize: '0.75em',
                                                            fontWeight: 'normal',
                                                        }}
                                                    >
                                                        {shortText}
                                                    </div>
                                                </span>
                                            </Tooltip>
                                        </TableCell>
                                    );
                                })}
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {stints.map((stint) => {
                                const stintIndex = stint - 1;
                                return (
                                    <StintRow
                                        key={stint}
                                        stintNumber={stint}
                                        isOptional={stint > stintsQuantity}
                                        isRequired={stint <= stintsQuantity}
                                        teams={teams}
                                        kartHasFixedNumber={kartHasFixedNumber}
                                        activeTeam={
                                            active && active.stintIndex === stintIndex
                                                ? active.team
                                                : null
                                        }
                                        onActivate={onActivate}
                                        onClose={onClose}
                                        onNavigate={onNavigate}
                                    />
                                );
                            })}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
        </SectionWrapper>
    );
};

export default StintsByPilots;
