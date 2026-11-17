import React from 'react';
import {
  ProRepertoireTree,
  RepertoireMasteryRecord,
  UserPreferences,
  UserProgress,
} from '../types/xiangqi';
import { ProRepertoireTrainer } from './ProRepertoireTrainer';

interface OpeningWorkspaceProps {
  prefs: UserPreferences;
  progress: UserProgress;
  quickJump?: {
    id: number;
    repertoireId: string;
    branchIndex?: number;
    cursorPly?: number;
  } | null;
  onConsumeQuickJump?: () => void;
  onUpdateRepertoireMastery: (repertoireId: string, record: RepertoireMasteryRecord) => void;
  onSaveCustomRepertoire: (tree: ProRepertoireTree) => void;
  onDeleteCustomRepertoire: (id: string) => void;
  onSendToPlay: (payload: {
    baseFen: string;
    movesIccs: string[];
    redName: string;
    blackName: string;
    opponentMode?: 'ai' | 'local-pvp';
    enableAnalysis?: boolean;
  }) => void;
}

export const OpeningWorkspace: React.FC<OpeningWorkspaceProps> = ({
  prefs,
  progress,
  quickJump,
  onConsumeQuickJump,
  onUpdateRepertoireMastery,
  onSaveCustomRepertoire,
  onDeleteCustomRepertoire,
  onSendToPlay,
}) => {
  return (
    <ProRepertoireTrainer
      prefs={prefs}
      progress={progress}
      quickJump={quickJump}
      onConsumeQuickJump={onConsumeQuickJump}
      onUpdateMastery={onUpdateRepertoireMastery}
      onSaveCustomRepertoire={onSaveCustomRepertoire}
      onDeleteCustomRepertoire={onDeleteCustomRepertoire}
      onSendToPlay={onSendToPlay}
    />
  );
};
