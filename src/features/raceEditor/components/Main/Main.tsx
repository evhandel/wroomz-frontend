import CSVUploader from '../CSVUploader/CSVUploader';
import Settings from '../Settings/Settings';
import Results from '../Results/Results';
import ManualPenalties from '../ManualPenalties/ManualPenalties';
import { Grid } from './Main.styles';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Teams from '../Teams/Teams';
import StintsByPilots from '../StintsByPilots/StintsByPilots';
import EditorStintsTable from '../EditorStintsTable/EditorStintsTable';
import StintOverrides from '../StintOverrides/StintOverrides';
import { useShallow } from 'zustand/react/shallow';
import type { RaceResponse } from '@evhandel/wroomz-types';
import { EditorSnapshot } from '../../types';
import { RaceEditorProvider } from '../../store/RaceEditorStoreProvider';
import { useLivePublication, useRaceEditorStore } from '../../store/RaceEditorStoreProvider';
import { useSnackbar } from '../../../../context/SnackbarContext';
import type { LiveDraft, LiveSource } from '../../../live/recovery';

interface MainProps {
    initialRaceData?: RaceResponse;
    onCalculate?: (snapshot: EditorSnapshot) => void;
    raceName?: string;
    liveSource?: LiveSource;
    liveDraft?: LiveDraft | null;
}

const MainContent = () => {
    const { raceData, teams, results, calculate } = useRaceEditorStore(
        useShallow((s) => ({
            raceData: s.raceData,
            teams: s.teams,
            results: s.results,
            calculate: s.calculate,
        }))
    );
    const { showMessage } = useSnackbar();
    const { available } = useLivePublication();

    return (
        <Box sx={{ mt: 3 }}>
            <Grid>
                <CSVUploader />

                <Teams />

                <Settings />

                <ManualPenalties />
            </Grid>

            {(available || Boolean(teams?.length)) && <StintsByPilots />}

            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
                <Button
                    variant="contained"
                    disabled={Object.keys(raceData).length === 0}
                    onClick={() => calculate((msg) => showMessage(msg, 'warning'))}
                >
                    Calculate
                </Button>
            </Box>

            {results && (
                <>
                    <EditorStintsTable />

                    <StintOverrides />

                    <Results />
                </>
            )}
        </Box>
    );
};

const Main = (props: MainProps) => {
    return (
        <RaceEditorProvider {...props}>
            <MainContent />
        </RaceEditorProvider>
    );
};

export default Main;
