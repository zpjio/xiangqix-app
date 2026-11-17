import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  ClipboardPaste,
  Copy,
  FilePlus2,
  GraduationCap,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { DEMO_CLASS_RECEIPTS, DEMO_CLUB_ASSIGNMENTS } from '../data/clubAssignments';
import { PUZZLE_CHALLENGES } from '../data/puzzles';
import { TACTIC_ENCYCLOPEDIA } from '../data/tacticEncyclopedia';
import {
  ClubAssignmentPack,
  ClubAssignmentQuestion,
  ClubAssignmentReceipt,
} from '../types/xiangqi';
import {
  buildAssignmentShareUrl,
  decodeBatchAssignmentReceipts,
  encodeAssignmentPack,
} from '../utils/assignmentProtocol';
import { parseFen } from '../utils/xiangqiRules';
import { SegmentedTabs } from './ui/SegmentedTabs';

interface ClubCoachWorkbenchProps {
  customPacks: ClubAssignmentPack[];
  gradedReceipts: ClubAssignmentReceipt[];
  initialSubTab?: WorkbenchTab;
  prefillQuestion?: { fen: string; nonce: number } | null;
  onSaveCustomPack: (pack: ClubAssignmentPack) => void;
  onDeleteCustomPack: (packId: string) => void;
  onAddGradedReceipts: (receipts: ClubAssignmentReceipt[]) => void;
  onClearGradedReceipts: () => void;
  onStartPackAsStudent: (pack: ClubAssignmentPack) => void;
}

type WorkbenchTab = 'grade' | 'compose';
type BankFilter = 'all' | 'tactics' | 'ancient' | 'encyclopedia';

const QUESTION_CATALOG: ClubAssignmentQuestion[] = [
  ...TACTIC_ENCYCLOPEDIA.map((t) => ({
    id: t.id,
    title: `杀法 · ${t.name}`,
    kind: 'tactic' as const,
    fen: t.fen,
    hintIdea: t.drillHint,
    expectedSteps: t.expectedSteps,
    solutionIccs: t.solutionIccs,
  })),
  ...PUZZLE_CHALLENGES.map((p) => ({
    id: p.id,
    title: p.title,
    kind: (p.category === 'tactics' ? 'tactic' : 'puzzle') as 'tactic' | 'puzzle',
    fen: p.fen,
    hintIdea: p.hintIdea,
    expectedSteps: p.expectedSteps,
    solutionIccs: p.solutionIccs,
  })),
];

export const ClubCoachWorkbench: React.FC<ClubCoachWorkbenchProps> = ({
  customPacks,
  gradedReceipts,
  initialSubTab = 'grade',
  prefillQuestion,
  onSaveCustomPack,
  onDeleteCustomPack,
  onAddGradedReceipts,
  onClearGradedReceipts,
  onStartPackAsStudent,
}) => {
  const [subTab, setSubTab] = useState<WorkbenchTab>(initialSubTab);

  // ==================== 1. 批量阅卷与错题热力榜状态 ====================
  const [batchInput, setBatchInput] = useState('');
  const [batchMessage, setBatchMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [remedialNotice, setRemedialNotice] = useState<string | null>(null);

  // ==================== 2. 教练组卷发作业状态 ====================
  const [packTitle, setPackTitle] = useState('周末班专项巩固 · 杀法组合四题');
  const [coachName, setCoachName] = useState('张教练（棋社）');
  const [classLabel, setClassLabel] = useState('提高一班 · 课后打卡');
  const [selectedQuestions, setSelectedQuestions] = useState<ClubAssignmentQuestion[]>(() =>
    QUESTION_CATALOG.slice(0, 4)
  );
  const [bankFilter, setBankFilter] = useState<BankFilter>('all');
  const [bankSearch, setBankSearch] = useState('');
  const [customOpen, setCustomOpen] = useState(false);
  const [customQTitle, setCustomQTitle] = useState('');
  const [customQFen, setCustomQFen] = useState('');
  const [customQHint, setCustomQHint] = useState('');
  const [customQSolution, setCustomQSolution] = useState('');
  const [customQError, setCustomQError] = useState<string | null>(null);
  const [generatedPackInfo, setGeneratedPackInfo] = useState<{
    pack: ClubAssignmentPack;
    token: string;
    url: string;
  } | null>(null);

  useEffect(() => {
    if (!prefillQuestion) return;
    setSubTab('compose');
    setCustomOpen(true);
    setCustomQFen(prefillQuestion.fen);
    setCustomQError(null);
  }, [prefillQuestion]);

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard error
    }
  };

  // ==================== 批量阅卷汇总计算 ====================
  const gradingStats = useMemo(() => {
    if (gradedReceipts.length === 0) return null;
    const totalStudents = gradedReceipts.length;
    const avgPassPct = Math.round(
      gradedReceipts.reduce(
        (acc, r) => acc + (r.totalCount > 0 ? (r.passedCount / r.totalCount) * 100 : 0),
        0
      ) / totalStudents
    );
    const avgTimeSec = Math.round(
      gradedReceipts.reduce((acc, r) => acc + r.totalTimeSec, 0) / totalStudents
    );

    const qMap = new Map<
      string,
      {
        questionId: string;
        title: string;
        totalSubmissions: number;
        failCount: number;
        retryCount: number;
        totalAttempts: number;
        totalTime: number;
        wrongMoves: Record<string, number>;
      }
    >();

    for (const r of gradedReceipts) {
      for (const item of r.results) {
        const key = item.questionId || item.title;
        const existing = qMap.get(key) || {
          questionId: item.questionId,
          title: item.title,
          totalSubmissions: 0,
          failCount: 0,
          retryCount: 0,
          totalAttempts: 0,
          totalTime: 0,
          wrongMoves: {},
        };
        existing.totalSubmissions += 1;
        if (!item.passed) existing.failCount += 1;
        if (item.attempts > 1 || !item.passed) existing.retryCount += 1;
        existing.totalAttempts += item.attempts;
        existing.totalTime += item.timeSec;
        if (item.wrongMoveNotation) {
          existing.wrongMoves[item.wrongMoveNotation] =
            (existing.wrongMoves[item.wrongMoveNotation] || 0) + 1;
        }
        qMap.set(key, existing);
      }
    }

    const questionHeatmap = Array.from(qMap.values())
      .map((q) => {
        const struggleRate = Math.round((q.retryCount / Math.max(1, q.totalSubmissions)) * 100);
        const failRate = Math.round((q.failCount / Math.max(1, q.totalSubmissions)) * 100);
        const topWrongMoves = Object.entries(q.wrongMoves)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([mv, cnt]) => `${mv} (${cnt}人)`);
        return {
          ...q,
          struggleRate,
          failRate,
          avgTime: Math.round(q.totalTime / Math.max(1, q.totalSubmissions)),
          topWrongMoves,
        };
      })
      .sort((a, b) => b.struggleRate - a.struggleRate || b.failRate - a.failRate);

    const sortedStudents = [...gradedReceipts].sort((a, b) => {
      const pctA = a.totalCount > 0 ? a.passedCount / a.totalCount : 0;
      const pctB = b.totalCount > 0 ? b.passedCount / b.totalCount : 0;
      if (pctB !== pctA) return pctB - pctA;
      return a.totalTimeSec - b.totalTimeSec;
    });

    return {
      totalStudents,
      avgPassPct,
      avgTimeSec,
      questionHeatmap,
      sortedStudents,
    };
  }, [gradedReceipts]);

  const handleParseBatchReceipts = () => {
    const parsed = decodeBatchAssignmentReceipts(batchInput);
    if (parsed.length === 0) {
      setBatchMessage('未识别到有效 XQR1_ 回执码，请粘贴学员发回的回执口令或微信群接龙文本。');
      return;
    }
    onAddGradedReceipts(parsed);
    setBatchInput('');
    setBatchMessage(`成功解析并汇总 ${parsed.length} 份学员回执！`);
  };

  const handleGenerateRemedialPack = () => {
    if (!gradingStats) return;
    const allKnownQuestions = [
      ...DEMO_CLUB_ASSIGNMENTS.flatMap((p) => p.items),
      ...customPacks.flatMap((p) => p.items),
      ...QUESTION_CATALOG,
    ];

    const struggledIds = gradingStats.questionHeatmap
      .filter((q) => q.retryCount > 0)
      .map((q) => q.questionId);

    const matchedItems: ClubAssignmentQuestion[] = [];
    for (const qid of struggledIds) {
      const found = allKnownQuestions.find((x) => x.id === qid);
      if (found && !matchedItems.some((m) => m.id === found.id)) {
        matchedItems.push(found);
      }
    }

    if (matchedItems.length === 0) {
      setRemedialNotice('当前全班全部一次过关，暂无需要补练的高频错题！');
      return;
    }

    const pack: ClubAssignmentPack = {
      packId: `remedial-${Date.now().toString(36)}`,
      title: `全班高频错题巩固包（${matchedItems.length} 题）`,
      coachName: coachName.trim() || '棋社教练',
      classLabel: '错题二次巩固 · 针对性加练',
      createdAt: Date.now(),
      items: matchedItems,
    };
    onSaveCustomPack(pack);
    const token = encodeAssignmentPack(pack);
    const url = buildAssignmentShareUrl(token);
    setGeneratedPackInfo({ pack, token, url });
    setSubTab('compose');
    setRemedialNotice(`已自动抽取出 ${matchedItems.length} 道全班错题生成巩固作业包！`);
  };

  // ==================== 教练组卷逻辑 ====================
  const filteredCatalog = useMemo(() => {
    return QUESTION_CATALOG.filter((q) => {
      const isEnc = q.id.startsWith('tactic-');
      if (bankFilter === 'encyclopedia' && !isEnc) return false;
      if (bankFilter === 'tactics' && (isEnc || q.kind !== 'tactic')) return false;
      if (bankFilter === 'ancient' && q.kind !== 'puzzle') return false;
      if (bankSearch.trim()) {
        const kw = bankSearch.trim().toLowerCase();
        if (!q.title.toLowerCase().includes(kw) && !q.hintIdea.toLowerCase().includes(kw)) {
          return false;
        }
      }
      return true;
    });
  }, [bankFilter, bankSearch]);

  const toggleSelectQuestion = (q: ClubAssignmentQuestion) => {
    setSelectedQuestions((prev) => {
      if (prev.some((x) => x.id === q.id)) {
        return prev.filter((x) => x.id !== q.id);
      }
      if (prev.length >= 10) return prev;
      return [...prev, q];
    });
  };

  const handleAddCustomQuestion = () => {
    const title = customQTitle.trim() || '教练自拟杀法题';
    const fen = customQFen.trim();
    const parsedFen = parseFen(fen);
    if (parsedFen.error) {
      setCustomQError(`FEN 格式有误：${parsedFen.error}`);
      return;
    }
    const rawSol = customQSolution.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const solutionIccs: string[] = [];
    for (let i = 0; i + 4 <= rawSol.length; i += 4) {
      solutionIccs.push(rawSol.slice(i, i + 4));
    }
    if (solutionIccs.length === 0) {
      setCustomQError('请输入至少一步 ICCS 正解着法（如 c5c9 或 a1a9e9e8b2b8）');
      return;
    }

    const item: ClubAssignmentQuestion = {
      id: `custom-q-${Date.now().toString(36)}`,
      title,
      kind: 'tactic',
      fen,
      hintIdea: customQHint.trim() || '细察对手将门弱点与子力连线。',
      expectedSteps: Math.max(1, Math.ceil(solutionIccs.length / 2)),
      solutionIccs,
    };
    setSelectedQuestions((prev) => [...prev, item].slice(0, 10));
    setCustomQTitle('');
    setCustomQFen('');
    setCustomQHint('');
    setCustomQSolution('');
    setCustomQError(null);
    setCustomOpen(false);
  };

  const handlePublishPack = () => {
    if (selectedQuestions.length === 0) return;
    const pack: ClubAssignmentPack = {
      packId: `club-${Date.now().toString(36)}`,
      title: packTitle.trim() || '棋社专项作业单',
      coachName: coachName.trim() || '棋社教练',
      classLabel: classLabel.trim() || '课后专项打卡',
      createdAt: Date.now(),
      items: selectedQuestions,
    };
    onSaveCustomPack(pack);
    const token = encodeAssignmentPack(pack);
    const url = buildAssignmentShareUrl(token);
    setGeneratedPackInfo({ pack, token, url });
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 教务工作台顶部切换 */}
      <div
        className="p-4 sm:p-5 rounded-2xl border xq-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        style={{ borderColor: 'var(--xq-border-strong)' }}
      >
        <div>
          <div className="text-xs font-mono-tabular xq-text-muted">
            棋社教练教务工作台 · 离线二维码/口令无服务器协同
          </div>
          <h2 className="text-base sm:text-lg font-bold font-serif-sc xq-text-primary mt-0.5">
            {subTab === 'grade' ? '批量阅卷与全班错题热力榜' : '教练智能组卷与作业派发台'}
          </h2>
        </div>

        <SegmentedTabs
          ariaLabel="教练教务台功能切换"
          value={subTab}
          onChange={setSubTab}
          items={[
            {
              id: 'grade',
              label: `批量阅卷统计 (${gradedReceipts.length})`,
              icon: <BarChart3 className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-gold)' }} />,
            },
            {
              id: 'compose',
              label: '教练组卷派发',
              icon: <FilePlus2 className="w-3.5 h-3.5" style={{ color: 'var(--xq-accent-jade)' }} />,
            },
          ]}
        />
      </div>

      {subTab === 'grade' ? (
        <div className="flex flex-col gap-4">
          {/* 回执批量导入区 */}
          <div
            className="p-4 sm:p-5 rounded-2xl border xq-surface flex flex-col gap-3"
            style={{ borderColor: 'var(--xq-border-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-accent-gold)' }} />
                <h3 className="text-sm font-bold font-serif-sc xq-text-primary">
                  粘贴微信群 / 学员发回的 XQR1_ 回执（支持多条混合文本批量提取）
                </h3>
              </div>
              {gradedReceipts.length > 0 && (
                <button
                  type="button"
                  onClick={onClearGradedReceipts}
                  className="min-h-[40px] px-3 rounded-lg xq-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  清空班级报表
                </button>
              )}
            </div>

            <textarea
              value={batchInput}
              onChange={(e) => setBatchInput(e.target.value)}
              rows={4}
              placeholder="可直接整段复制微信群里学员交作业的聊天记录，系统会自动提取其中所有 XQR1_ 开头的回执码并生成全班错题热力榜…"
              className="w-full p-3 rounded-xl border text-xs font-mono-tech xq-elevated xq-text-primary leading-relaxed focus:outline-none focus:border-[var(--xq-accent-gold)]"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            />

            {batchMessage && (
              <div className="text-xs font-medium" style={{ color: 'var(--xq-accent-jade)' }}>
                {batchMessage}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  onAddGradedReceipts(DEMO_CLASS_RECEIPTS);
                  setBatchMessage('已载入「启蒙一班」6 名学员的真实感回执样例，方便预览全班错题热力分析！');
                }}
                className="min-h-[42px] px-3.5 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                <span>载入示例班级 6 份回执</span>
              </button>
              <button
                type="button"
                onClick={handleParseBatchReceipts}
                disabled={!batchInput.trim()}
                className="min-h-[42px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-40"
              >
                <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                <span>解析并汇入班级成绩单</span>
              </button>
            </div>
          </div>

          {/* 班级汇总结果区 */}
          {!gradingStats ? (
            <div
              className="p-8 rounded-2xl border xq-surface text-center flex flex-col items-center gap-2"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <BarChart3 className="w-8 h-8 xq-text-muted" />
              <div className="text-sm font-bold font-serif-sc xq-text-primary">尚未汇总学员回执</div>
              <p className="text-xs xq-text-secondary max-w-md leading-relaxed">
                点击上方「载入示例班级 6 份回执」即可体验全班成绩榜与单题错题热力分析，告别逐张查看学员截图的繁琐工作。
              </p>
            </div>
          ) : (
            <>
              {/* 3列 KPI 摘要条 */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl border xq-surface text-center" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <div className="text-xs xq-text-muted">实交作业人数</div>
                  <div className="text-xl sm:text-2xl font-bold font-mono-tabular xq-text-primary mt-1">
                    {gradingStats.totalStudents} 人
                  </div>
                </div>
                <div className="p-4 rounded-2xl border xq-surface text-center" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <div className="text-xs xq-text-muted">全班平均通过率</div>
                  <div
                    className="text-xl sm:text-2xl font-bold font-mono-tabular mt-1"
                    style={{ color: 'var(--xq-accent-jade)' }}
                  >
                    {gradingStats.avgPassPct}%
                  </div>
                </div>
                <div className="p-4 rounded-2xl border xq-surface text-center" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                  <div className="text-xs xq-text-muted">全班平均用时</div>
                  <div className="text-xl sm:text-2xl font-bold font-mono-tabular xq-text-primary mt-1">
                    {gradingStats.avgTimeSec}s
                  </div>
                </div>
              </div>

              {/* 单题错题热力榜 + 一键巩固包 */}
              <div
                className="p-4 sm:p-5 rounded-2xl border xq-surface flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold font-serif-sc xq-text-primary flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--xq-eval-red)' }} />
                      <span>单题失误热力榜（按卡壳率排序 · 辅助课前精准备课）</span>
                    </h3>
                    <p className="text-xs xq-text-muted mt-0.5">
                      统计每道题的未通过与多次试错比例，自动抓取全班最高频的误走着法
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleGenerateRemedialPack}
                    className="min-h-[42px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>一键生成全班错题巩固包</span>
                  </button>
                </div>

                {remedialNotice && (
                  <div className="text-xs font-medium" style={{ color: 'var(--xq-accent-jade)' }}>
                    {remedialNotice}
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  {gradingStats.questionHeatmap.map((q, idx) => (
                    <div
                      key={q.questionId}
                      className="p-3 rounded-xl xq-elevated flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold xq-text-primary flex items-center gap-2">
                          <span className="font-mono-tabular xq-text-muted">#{idx + 1}</span>
                          <span>{q.title}</span>
                          <span
                            className="font-mono-tabular"
                            style={{
                              color: q.struggleRate >= 40 ? 'var(--xq-eval-red)' : 'var(--xq-accent-jade)',
                            }}
                          >
                            卡壳率 {q.struggleRate}%
                          </span>
                        </div>
                        <div className="text-[11px] xq-text-secondary mt-0.5">
                          {q.topWrongMoves.length > 0
                            ? `高频错着：${q.topWrongMoves.join(' · ')}`
                            : '全班暂无失误记录，一次过关率极高'}
                        </div>
                      </div>
                      <div className="text-[11px] font-mono-tabular xq-text-muted shrink-0 whitespace-nowrap">
                        未通过 {q.failCount}/{q.totalSubmissions} 人 · 均时 {q.avgTime}s
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 学员成绩明细榜 */}
              <div
                className="p-4 sm:p-5 rounded-2xl border xq-surface flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <h3 className="text-sm font-bold font-serif-sc xq-text-primary">学员作业成绩明细榜</h3>
                <div className="flex flex-col gap-2">
                  {gradingStats.sortedStudents.map((st, idx) => {
                    const passPct = st.totalCount > 0 ? Math.round((st.passedCount / st.totalCount) * 100) : 0;
                    const wrongItems = st.results.filter((r) => !r.passed || r.attempts > 1);
                    return (
                      <div
                        key={`${st.studentName}-${st.completedAt}-${idx}`}
                        className="p-3 rounded-xl xq-elevated flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold font-serif-sc xq-text-primary">
                            {idx + 1}. {st.studentName}
                            <span className="ml-2 font-normal text-[11px] xq-text-muted">{st.packTitle}</span>
                          </div>
                          {wrongItems.length > 0 && (
                            <div className="text-[11px] xq-text-secondary mt-0.5 truncate">
                              卡壳题：{wrongItems.map((w) => `${w.title}${w.wrongMoveNotation ? `(误${w.wrongMoveNotation})` : ''}`).join('、')}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-3 font-mono-tabular shrink-0 whitespace-nowrap">
                          <span
                            className="font-semibold"
                            style={{
                              color: passPct === 100 ? 'var(--xq-accent-jade)' : 'var(--xq-accent-gold)',
                            }}
                          >
                            {st.passedCount}/{st.totalCount} ({passPct}%)
                          </span>
                          <span className="xq-text-muted">{st.totalTimeSec}s</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* ==================== 2. 教练智能组卷与作业派发台 ==================== */
        <div className="flex flex-col gap-4">
          {remedialNotice && (
            <div
              className="p-3 rounded-xl border xq-elevated text-xs font-medium"
              style={{ borderColor: 'var(--xq-accent-jade)', color: 'var(--xq-accent-jade)' }}
            >
              {remedialNotice}
            </div>
          )}

          {/* 生成结果与一键分享卡片 */}
          {generatedPackInfo && (
            <div
              className="p-4 sm:p-5 rounded-2xl border xq-elevated flex flex-col gap-3"
              style={{ borderColor: 'var(--xq-accent-gold)' }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-xs font-semibold" style={{ color: 'var(--xq-accent-gold)' }}>
                    作业包已就绪 · 可直接发至微信/QQ班级群
                  </div>
                  <h3 className="text-base font-bold font-serif-sc xq-text-primary mt-0.5">
                    {generatedPackInfo.pack.title}（{generatedPackInfo.pack.items.length} 题）
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onStartPackAsStudent(generatedPackInfo.pack)}
                  className="min-h-[42px] px-3.5 rounded-xl xq-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>以学员视角试做此卷</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => copyText('gen-token', generatedPackInfo.token)}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {copiedId === 'gen-token' ? (
                    <>
                      <Check className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} />
                      <span>已复制 XQA1_ 作业口令</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>复制 XQA1_ 作业口令</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => copyText('gen-url', generatedPackInfo.url)}
                  className="min-h-[44px] px-3 rounded-xl xq-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {copiedId === 'gen-url' ? (
                    <>
                      <Check className="w-4 h-4" style={{ color: 'var(--xq-accent-jade)' }} />
                      <span>已复制直达作业链接</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-4 h-4" />
                      <span>复制直达链接（?xqa=）</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* 左侧：基础信息 + 题库选题 */}
            <div
              className="lg:col-span-7 p-4 sm:p-5 rounded-2xl border xq-surface flex flex-col gap-3.5"
              style={{ borderColor: 'var(--xq-border-subtle)' }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={packTitle}
                  onChange={(e) => setPackTitle(e.target.value)}
                  placeholder="作业单标题"
                  className="min-h-[42px] px-3 py-2 rounded-xl border text-xs xq-elevated xq-text-primary"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                />
                <input
                  type="text"
                  value={coachName}
                  onChange={(e) => setCoachName(e.target.value)}
                  placeholder="教练姓名"
                  className="min-h-[42px] px-3 py-2 rounded-xl border text-xs xq-elevated xq-text-primary"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                />
                <input
                  type="text"
                  value={classLabel}
                  onChange={(e) => setClassLabel(e.target.value)}
                  placeholder="班级/分组标签"
                  className="min-h-[42px] px-3 py-2 rounded-xl border text-xs xq-elevated xq-text-primary"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                />
              </div>

              {/* 题库筛选栏 */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <div className="overflow-x-auto no-scrollbar">
                  <SegmentedTabs
                    size="sm"
                    ariaLabel="组卷题库来源筛选"
                    value={bankFilter}
                    onChange={setBankFilter}
                    items={[
                      { id: 'all', label: '全部题库' },
                      { id: 'encyclopedia', label: '杀法图鉴' },
                      { id: 'tactics', label: '经典杀局' },
                      { id: 'ancient', label: '古谱名局' },
                    ]}
                  />
                </div>
                <div className="relative sm:w-44">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 xq-text-muted pointer-events-none" />
                  <input
                    type="text"
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    placeholder="搜题名"
                    className="w-full min-h-[38px] pl-8 pr-2.5 rounded-xl border text-xs xq-elevated xq-text-primary"
                    style={{ borderColor: 'var(--xq-border-subtle)' }}
                  />
                </div>
              </div>

              {/* 题库列表 */}
              <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto pr-1">
                {filteredCatalog.map((q) => {
                  const isSelected = selectedQuestions.some((x) => x.id === q.id);
                  return (
                    <div
                      key={q.id}
                      className="p-2.5 rounded-xl xq-elevated flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold xq-text-primary truncate">{q.title}</div>
                        <div className="text-[11px] xq-text-muted truncate">
                          {q.expectedSteps} 步杀 · {q.hintIdea}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleSelectQuestion(q)}
                        className={`min-h-[40px] px-3 rounded-lg text-xs font-medium shrink-0 whitespace-nowrap cursor-pointer ${
                          isSelected ? 'xq-btn-primary' : 'xq-btn-secondary'
                        }`}
                      >
                        {isSelected ? '已选入' : '+ 选入'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* 教练手动新增 FEN 自定义题 */}
              <div className="pt-2 border-t flex flex-col gap-2" style={{ borderColor: 'var(--xq-border-subtle)' }}>
                <button
                  type="button"
                  onClick={() => setCustomOpen((v) => !v)}
                  className="self-start min-h-[38px] px-3 rounded-xl xq-btn-secondary text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{customOpen ? '收起自拟 FEN 题' : '添加自拟 FEN 题目'}</span>
                </button>

                {customOpen && (
                  <div className="p-3 rounded-xl xq-elevated flex flex-col gap-2">
                    <input
                      type="text"
                      value={customQTitle}
                      onChange={(e) => setCustomQTitle(e.target.value)}
                      placeholder="题目名称（如：铁门栓变例）"
                      className="min-h-[38px] px-2.5 rounded-lg border text-xs xq-surface xq-text-primary"
                      style={{ borderColor: 'var(--xq-border-subtle)' }}
                    />
                    <input
                      type="text"
                      value={customQFen}
                      onChange={(e) => setCustomQFen(e.target.value)}
                      placeholder="粘贴中国象棋 FEN（如：3k5/3aa4/9/9/2R6/9/9/4C4/9/4K4 w - - 0 1）"
                      className="min-h-[38px] px-2.5 rounded-lg border text-xs font-mono-tech xq-surface xq-text-primary"
                      style={{ borderColor: 'var(--xq-border-subtle)' }}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={customQSolution}
                        onChange={(e) => setCustomQSolution(e.target.value)}
                        placeholder="正解 ICCS 序列（如：c5c9）"
                        className="min-h-[38px] px-2.5 rounded-lg border text-xs font-mono-tech xq-surface xq-text-primary"
                        style={{ borderColor: 'var(--xq-border-subtle)' }}
                      />
                      <input
                        type="text"
                        value={customQHint}
                        onChange={(e) => setCustomQHint(e.target.value)}
                        placeholder="思路锦囊（选填）"
                        className="min-h-[38px] px-2.5 rounded-lg border text-xs xq-surface xq-text-primary"
                        style={{ borderColor: 'var(--xq-border-subtle)' }}
                      />
                    </div>
                    {customQError && (
                      <div className="text-xs font-medium" style={{ color: 'var(--xq-eval-red)' }}>
                        {customQError}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleAddCustomQuestion}
                      className="self-end min-h-[38px] px-3.5 rounded-lg xq-btn-primary text-xs font-semibold cursor-pointer"
                    >
                      加入待发题单
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* 右侧：已选题目预览与生成派发 */}
            <aside className="lg:col-span-5 flex flex-col gap-3">
              <div
                className="p-4 sm:p-5 rounded-2xl border xq-surface flex flex-col gap-3"
                style={{ borderColor: 'var(--xq-border-subtle)' }}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold font-serif-sc xq-text-primary">
                    本卷已选题目（{selectedQuestions.length}/10）
                  </h3>
                  {selectedQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedQuestions([])}
                      className="text-xs xq-text-muted hover:underline cursor-pointer"
                    >
                      清空
                    </button>
                  )}
                </div>

                {selectedQuestions.length === 0 ? (
                  <div className="p-6 rounded-xl xq-elevated text-center text-xs xq-text-muted">
                    请从左侧题库勾选 1~10 道题目组成课后作业单
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
                    {selectedQuestions.map((q, idx) => (
                      <div
                        key={q.id}
                        className="px-3 py-2 rounded-xl xq-elevated flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-medium xq-text-primary truncate">
                          {idx + 1}. {q.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleSelectQuestion(q)}
                          aria-label={`移除 ${q.title}`}
                          className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center xq-text-muted hover:text-[var(--xq-eval-red)] cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  disabled={selectedQuestions.length === 0}
                  onClick={handlePublishPack}
                  className="min-h-[46px] px-4 rounded-xl xq-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-40"
                >
                  <GraduationCap className="w-4 h-4 shrink-0" />
                  <span>生成作业口令（XQA1_）并存档</span>
                </button>
              </div>

              {/* 教练已组卷历史存档 */}
              {customPacks.length > 0 && (
                <div
                  className="p-4 rounded-2xl border xq-surface flex flex-col gap-2.5"
                  style={{ borderColor: 'var(--xq-border-subtle)' }}
                >
                  <h4 className="text-xs font-bold font-serif-sc xq-text-primary">
                    我已派发的作业卷存档 ({customPacks.length})
                  </h4>
                  <div className="flex flex-col gap-2">
                    {customPacks.map((pack) => {
                      const tok = encodeAssignmentPack(pack);
                      return (
                        <div
                          key={pack.packId}
                          className="p-2.5 rounded-xl xq-elevated flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold xq-text-primary truncate">{pack.title}</div>
                            <div className="text-[11px] xq-text-muted font-mono-tabular">
                              {pack.items.length} 题 · {pack.classLabel || '课后作业'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => copyText(`pack-${pack.packId}`, tok)}
                              className="min-h-[40px] px-2.5 rounded-lg xq-btn-secondary text-[11px] font-medium cursor-pointer whitespace-nowrap"
                            >
                              {copiedId === `pack-${pack.packId}` ? '已复制' : '口令'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartPackAsStudent(pack)}
                              className="min-h-[40px] px-2.5 rounded-lg xq-btn-primary text-[11px] font-medium cursor-pointer whitespace-nowrap"
                            >
                              试做
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteCustomPack(pack.packId)}
                              aria-label="删除作业卷"
                              className="min-w-[40px] min-h-[40px] rounded-lg xq-btn-secondary flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
};
