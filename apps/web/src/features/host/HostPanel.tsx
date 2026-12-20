import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  Clock,
  Download,
  EyeOff,
  HelpCircle,
  KeyRound,
  Lock,
  MonitorPlay,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { DEFAULT_TARGET_DATE } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';

const CustomMovieModal = lazy(() =>
  import('./CustomMovieModal').then((m) => ({ default: m.CustomMovieModal }))
);

function getDefaultDateParts(): { date: string; time: string } {
  const direct = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(DEFAULT_TARGET_DATE);
  if (direct) return { date: direct[1]!, time: direct[2]! };
  return { date: '2027-12-17', time: '00:00' };
}

function parseBrasiliaDateTime(iso: string): { date: string; time: string } {
  const trimmed = (iso || '').trim();
  const direct = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(trimmed);
  if (direct && trimmed.endsWith('-03:00')) {
    return { date: direct[1]!, time: direct[2]! };
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(parsed);
      const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
      const y = get('year');
      const m = get('month');
      const d = get('day');
      const hh = get('hour') === '24' ? '00' : get('hour');
      const mm = get('minute');
      if (y && m && d && hh && mm) {
        return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
      }
    } catch {
      // fallback below
    }
  }
  return getDefaultDateParts();
}

function formatBrasiliaPreview(dateStr: string, timeStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return 'Selecione uma data válida';
  }
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '00:00';
  const d = new Date(`${dateStr}T${safeTime}:00-03:00`);
  if (Number.isNaN(d.getTime())) {
    return 'Data inválida';
  }
  const datePretty = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(d);
  return `${datePretty} às ${safeTime} (Horário de Brasília)`;
}

export function HostPanel({ expanded = true }: { expanded?: boolean }) {
  const {
    room,
    me,
    health,
    isSoloMode,
    streamState,
    isBroadcasting,
    streamSetupOpen,
    setStreamSetupOpen,
    joinScreenShare,
    hostLeave,
    rotateInviteKey,
    openVoting,
    revealVoting,
    resetVoting,
    updateSettings,
    exportBackup,
    importBackup,
    showToast,
  } = useRoom();

  const defaultParts = getDefaultDateParts();
  const [blindChoice, setBlindChoice] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [addMovieOpen, setAddMovieOpen] = useState(false);
  const [showDateConfig, setShowDateConfig] = useState(false);
  const [targetDatePart, setTargetDatePart] = useState(defaultParts.date);
  const [targetTimePart, setTargetTimePart] = useState(defaultParts.time);
  const [titleInput, setTitleInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (room) {
      setBlindChoice(room.settings.blindVoting);
      const parsed = parseBrasiliaDateTime(room.settings.targetDate);
      setTargetDatePart(parsed.date);
      setTargetTimePart(parsed.time);
      setTitleInput(room.settings.title);
    }
  }, [room?.code, room?.settings.blindVoting, room?.settings.targetDate, room?.settings.title]);

  useEffect(() => {
    if (!confirmReset) return;
    const timer = window.setTimeout(() => setConfirmReset(false), 5_000);
    return () => window.clearTimeout(timer);
  }, [confirmReset]);

  if (!room || !me?.isHost || !expanded) return null;

  const votingStatus = room.voting.status;
  const statusPill =
    votingStatus === 'open'
      ? {
          label: room.voting.blind ? 'Votação Secreta Aberta' : 'Votação Aberta',
          cls: 'bg-rose-500/20 text-rose-100 border border-crimson-400/50',
        }
      : votingStatus === 'revealed'
        ? {
            label: 'Vencedor Revelado',
            cls: 'bg-slate-200/15 text-slate-100 border border-slate-300/40',
          }
        : {
            label: 'Votação Fechada',
            cls: 'bg-zinc-800 text-zinc-300 border border-zinc-700',
          };

  const handleExport = async () => {
    try {
      const payload = await exportBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `secret-wars-${room.code.toLowerCase()}-backup.json`;
      link.click();
      URL.revokeObjectURL(url);
      showToast('Backup JSON exportado!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao exportar.', 'error');
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await importBackup(parsed);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Arquivo JSON inválido.',
        'error'
      );
    }
  };

  const handleSaveRoomMeta = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDatePart)) {
      showToast('Selecione uma data válida para a contagem.', 'error');
      return;
    }
    const safeTime = /^\d{2}:\d{2}$/.test(targetTimePart) ? targetTimePart : '00:00';
    const nextIso = `${targetDatePart}T${safeTime}:00-03:00`;
    try {
      await updateSettings({
        ...(titleInput.trim() ? { title: titleInput.trim() } : {}),
        targetDate: nextIso,
      });
      setShowDateConfig(false);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Data ou horário inválido.',
        'error'
      );
    }
  };

  const handleRotateInvite = async () => {
    try {
      const nextKey = await rotateInviteKey();
      if (nextKey) {
        const url = new URL(window.location.href);
        url.searchParams.set('sala', room.code);
        url.searchParams.set('convite', nextKey);
        try {
          await navigator.clipboard.writeText(url.toString());
          showToast('Novo link de convite gerado e copiado! O antigo foi revogado.', 'success');
        } catch {
          showToast('Novo link de convite gerado! Use Copiar Convite para compartilhar.', 'success');
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao gerar novo convite.', 'error');
    }
  };

  const formattedDefaultBtnDate = (() => {
    const [y, m, d] = defaultParts.date.split('-');
    return `${d}/${m}/${y}`;
  })();

  return (
    <section
      aria-label="Painel do Host"
      className="mb-5 rounded-2xl bg-gradient-to-r from-rose-950/75 via-obsidian-800 to-obsidian-900 border border-crimson-400/45 p-4 sm:p-5 shadow-2xl space-y-4"
    >
      {/* Discreet persistence notice ONLY when running on Render free tier without Turso */}
      {!isSoloMode && health?.ephemeralWarning === true && (
        <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-sky-500/10 border border-sky-400/40 text-sky-100 text-xs">
          <AlertTriangle className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
          <span>
            <strong>Armazenamento temporário no Render:</strong> configure{' '}
            <code className="text-white">TURSO_DATABASE_URL</code> para persistência automática
            ou baixe um backup JSON ao final da call.
          </span>
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-crimson-400/45 flex items-center justify-center text-yellow-300 font-bold text-lg shrink-0">
            ♛
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-lg font-bold uppercase tracking-wider text-white">
                Painel do Host
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${statusPill.cls}`}
              >
                {statusPill.label}
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              Comande votações, transmissão de tela, trava de progresso, filmes extras e backup da sala.
            </p>
          </div>
        </div>

        {/* Voting & Lock controls */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-obsidian-950/80 border border-zinc-700 text-xs text-zinc-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={blindChoice}
              onChange={(e) => setBlindChoice(e.target.checked)}
              className="accent-rose-500"
            />
            <EyeOff className="w-3.5 h-3.5 text-rose-400" />
            🎭 Voto Secreto
          </label>

          <button
            type="button"
            disabled={votingStatus === 'open'}
            onClick={() => void openVoting({ blind: blindChoice, resetExistingVotes: false })}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-crimson-400 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
          >
            Abrir Votação
          </button>

          <button
            type="button"
            disabled={votingStatus !== 'open'}
            onClick={() => void revealVoting()}
            className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed text-obsidian-950 text-xs font-bold uppercase tracking-wider transition cursor-pointer"
          >
            Revelar Vencedor
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Resetar Votação
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmReset(false);
                void resetVoting();
              }}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
            >
              Confirmar Reset?
            </button>
          )}
        </div>
      </div>

      {/* Room Management Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-white/10">
        <div className="flex flex-wrap items-center gap-2">
          {!isSoloMode && (() => {
            const anotherHostStreaming = Boolean(
              streamState?.active &&
                streamState.hostParticipantId &&
                streamState.hostParticipantId !== me?.id
            );
            return (
              <button
                type="button"
                onClick={() =>
                  anotherHostStreaming ? joinScreenShare() : setStreamSetupOpen(!streamSetupOpen)
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                  isBroadcasting
                    ? 'bg-red-500/20 border-red-400/50 text-red-200 hover:bg-red-500/30'
                    : 'bg-obsidian-950 hover:bg-obsidian-700 border-rose-500/45 text-rose-200'
                }`}
              >
                <MonitorPlay className="w-3.5 h-3.5" />
                {isBroadcasting
                  ? 'Transmissão ao Vivo'
                  : anotherHostStreaming
                    ? 'Assistir Transmissão Ao Vivo'
                    : 'Transmitir Tela'}
              </button>
            );
          })()}

          {!isSoloMode && (
            <label
              title="Quando ativado, apenas o Host pode marcar ou desmarcar filmes como assistidos (evita que convidados alterem o progresso por engano)."
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-obsidian-950/80 border border-zinc-700 text-xs text-zinc-200 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={room.settings.lockProgress}
                onChange={(e) =>
                  void updateSettings({ lockProgress: e.target.checked })
                }
                className="accent-rose-500"
              />
              <Lock className="w-3.5 h-3.5 text-zinc-300" />
              Travar Progresso
              <HelpCircle className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
            </label>
          )}

          <button
            type="button"
            onClick={() => setAddMovieOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-rose-500/45 text-rose-200 text-xs font-semibold transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar Filme
          </button>

          <button
            type="button"
            onClick={() => setShowDateConfig((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
              showDateConfig
                ? 'bg-rose-500/20 border-crimson-400/55 text-rose-100'
                : 'bg-obsidian-950 hover:bg-obsidian-700 border-zinc-700 text-zinc-300'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Título & Data Alvo
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Backup JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Importar Backup
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          {!isSoloMode && (
            <button
              type="button"
              onClick={() => void handleRotateInvite()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-rose-500/45 text-rose-200 text-xs font-semibold transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Novo Convite
            </button>
          )}
          {!isSoloMode && (
            <button
              type="button"
              onClick={() => void hostLeave()}
              className="px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-red-500/15 border border-zinc-700 hover:border-red-500/40 text-zinc-300 hover:text-red-300 text-xs font-semibold transition cursor-pointer"
            >
              Sair do Modo Host
            </button>
          )}
        </div>
      </div>

      {showDateConfig && (
        <div className="rounded-xl bg-obsidian-950/70 border border-zinc-800 p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <label
                htmlFor="host-room-title"
                className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
              >
                Título da Maratona
              </label>
              <input
                id="host-room-title"
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Ex: Maratona Vingadores: Secret Wars"
                className="w-full px-3 py-2 rounded-lg bg-obsidian-950 border border-zinc-700 text-xs text-white focus:border-crimson-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="host-target-date"
                className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
              >
                <Calendar className="w-3 h-3 text-rose-400" />
                Data da Meta
              </label>
              <input
                id="host-target-date"
                type="date"
                value={targetDatePart}
                onChange={(e) => setTargetDatePart(e.target.value)}
                style={{ colorScheme: 'dark' }}
                className="w-full px-3 py-2 rounded-lg bg-obsidian-950 border border-zinc-700 text-xs text-white focus:border-crimson-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="host-target-time"
                className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
              >
                <Clock className="w-3 h-3 text-rose-400" />
                Horário (Brasília)
              </label>
              <input
                id="host-target-time"
                type="time"
                value={targetTimePart}
                onChange={(e) => setTargetTimePart(e.target.value)}
                style={{ colorScheme: 'dark' }}
                className="w-full px-3 py-2 rounded-lg bg-obsidian-950 border border-zinc-700 text-xs text-white focus:border-crimson-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
            <span className="text-[11px] text-rose-200 font-medium">
              Prévia da contagem: <strong>{formatBrasiliaPreview(targetDatePart, targetTimePart)}</strong>
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const reset = parseBrasiliaDateTime(DEFAULT_TARGET_DATE);
                  setTargetDatePart(reset.date);
                  setTargetTimePart(reset.time);
                }}
                className="px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition cursor-pointer"
              >
                Estreia ({formattedDefaultBtnDate})
              </button>
              <button
                type="button"
                onClick={() => void handleSaveRoomMeta()}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-crimson-400 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Salvar Configurações
              </button>
            </div>
          </div>
        </div>
      )}

      {addMovieOpen && (
        <Suspense fallback={null}>
          <CustomMovieModal open={addMovieOpen} onClose={() => setAddMovieOpen(false)} />
        </Suspense>
      )}
    </section>
  );
}
