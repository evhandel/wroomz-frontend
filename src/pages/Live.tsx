import Box from '@mui/material/Box';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type { LiveSnapshot, LiveStint } from '../features/live/types';
import { useLiveViewer } from '../features/live/useLiveViewer';
import { stintColor } from '../features/live/viewerState';

const localTime = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
});

const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

function Stint({
    stint,
    active,
    limit,
    now,
}: {
    stint: LiveStint;
    active: boolean;
    limit: number | null;
    now: number;
}) {
    const at = stint.stintNumber === 1 ? null : stint.capturedAt;
    const time = at ? localTime.format(new Date(at)) : '';
    const color = active ? stintColor(at, limit, now) : null;
    const kart = stint.kart ? `#${stint.kart}` : null;
    const label = kart ? `${stint.pilot} · ${kart}` : stint.pilot;

    return (
        <Box title={label} sx={{ position: 'relative', pl: '7px' }}>
            {color && at && (
                <Box
                    role='img'
                    aria-label={`Elapsed stint time: ${Math.max(0, Math.floor((now - Date.parse(at)) / 60_000))} of ${limit} minutes`}
                    sx={{
                        bgcolor: color,
                        width: '3px',
                        borderRadius: '3px',
                        position: 'absolute',
                        inset: '2px auto 2px 0',
                    }}
                />
            )}
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '3px', fontWeight: 600 }}>
                <Box component='span' sx={{ ...ellipsis, minWidth: 0 }}>
                    {stint.pilot}
                </Box>
                {kart && (
                    <Box component='span' sx={{ ...ellipsis, maxWidth: '45%', flexShrink: 0 }}>
                        · {kart}
                    </Box>
                )}
            </Box>
            {at && (
                <Box
                    component='time'
                    dateTime={at}
                    title={`${time} local time`}
                    sx={{
                        color: 'text.secondary',
                        fontSize: 11,
                        fontVariantNumeric: 'tabular-nums',
                    }}
                >
                    ~{time}
                </Box>
            )}
        </Box>
    );
}

function StintsTable({ snapshot, now }: { snapshot: LiveSnapshot; now: number }) {
    const teams = snapshot.teams.map((team) => ({
        ...team,
        byNumber: new Map(team.stints.map((stint) => [stint.stintNumber, stint])),
        last: Math.max(0, ...team.stints.map(({ stintNumber }) => stintNumber)),
    }));
    const rowCount = Math.max(0, ...teams.map(({ last }) => last));

    return (
        <>
            {teams.length > 0 && (
                <TableContainer
                    tabIndex={0}
                    aria-label='Live stints table'
                    sx={{
                        maxHeight: 'calc(100dvh - 120px)',
                        border: 1,
                        borderColor: 'divider',
                        borderRadius: 1,
                    }}
                >
                    <Table
                        stickyHeader
                        size='small'
                        aria-label='Stints by team'
                        sx={{
                            tableLayout: 'fixed',
                            minWidth: 46 + 104 * teams.length,
                            '& .MuiTableCell-root': {
                                px: '6px',
                                py: '5px',
                                verticalAlign: 'top',
                                fontSize: 12,
                            },
                        }}
                    >
                        <TableHead>
                            <TableRow>
                                <TableCell scope='col' sx={{ width: 46, fontWeight: 700 }}>
                                    Stint
                                </TableCell>
                                {teams.map(({ number, label }) => (
                                    <TableCell
                                        scope='col'
                                        key={number}
                                        title={label ? `#${number} · ${label}` : `#${number}`}
                                    >
                                        <Box sx={{ ...ellipsis, fontWeight: 800 }}>#{number}</Box>
                                        {label && <Box sx={ellipsis}>{label}</Box>}
                                    </TableCell>
                                ))}
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {Array.from({ length: rowCount }, (_, i) => i + 1).map((number) => (
                                <TableRow key={number}>
                                    <TableCell
                                        component='th'
                                        scope='row'
                                        sx={{ color: 'text.secondary' }}
                                    >
                                        {number}
                                    </TableCell>
                                    {teams.map((team) => {
                                        const stint = team.byNumber.get(number);
                                        return (
                                            <TableCell key={team.number}>
                                                {stint && (
                                                    <Stint
                                                        stint={stint}
                                                        active={number === team.last}
                                                        limit={snapshot.maxStintMinutes}
                                                        now={now}
                                                    />
                                                )}
                                            </TableCell>
                                        );
                                    })}
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
            {rowCount === 0 && (
                <Typography sx={{ mt: 2 }}>Waiting for the first stints.</Typography>
            )}
        </>
    );
}

export function Live() {
    const { state, now, connection } = useLiveViewer();
    const snapshot = state?.snapshot;
    const status =
        connection === 'reconnecting'
            ? 'Connection lost. Reconnecting…'
            : !state
              ? 'Loading live stints…'
              : null;
    return (
        <Box sx={{ px: { xs: 1, sm: 2 } }}>
            <Typography
                component='h1'
                variant='h5'
                title={snapshot?.raceName}
                sx={{ ...ellipsis, mb: status ? 0 : 2 }}
            >
                {snapshot?.raceName ?? 'Live stints'}
            </Typography>
            {status && (
                <Typography
                    role='status'
                    variant='body2'
                    color={connection === 'reconnecting' ? 'warning.dark' : 'text.secondary'}
                    sx={{ mt: 0.5, mb: 1.5 }}
                >
                    {status}
                </Typography>
            )}
            {snapshot ? (
                <StintsTable snapshot={snapshot} now={now} />
            ) : (
                state && <Typography>No active live broadcast.</Typography>
            )}
        </Box>
    );
}
