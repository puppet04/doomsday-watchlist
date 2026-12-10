import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  Download,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { useRoom } from '../../store/RoomContext';
import { CustomMovieModal } from './CustomMovieModal';

export function HostPanel({ expanded = true }: { expanded?: boolean }) {
  const {
    room,
    me,
    health,
    isSoloMode,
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

  const [blindChoice, setBlindChoice] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [addMovieOpen, setAddMovieOpen] = useState(false);
  const [showDateConfig, setShowDateConfig] = useState(false);
  const [targetDateInput, setTargetDateInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (room) {
      setBlindChoice(room.settings.blindVoting);
      setTargetDateInput(room.settings.targetDate);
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
          cls: 'bg-emerald-500/20 text-doom-400 border border-doom-400/40',
        }
      : votingStatus === 'revealed'
        ? {
            label: 'Vencedor Revelado',
            cls: 'bg-amber-400/20 text-amber-300 border border-amber-400/40',
          }
        : {
            label: 'Votação Fechada',
            cls: 'bg-slate-800 text-slate-300 border border-slate-700',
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
      link.download = `doomsday-${room.code.toLowerCase()}-backup.json`;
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
    try {
      await updateSettings({
        ...(titleInput.trim() ? { title: titleInput.trim() } : {}),
        ...(targetDateInput.trim() ? { targetDate: targetDateInput.trim() } : {}),
      });
      setShowDateConfig(false);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Formato de data inválido (use ISO com fuso).',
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

  return (
    <section
      aria-label="Painel do Host"
      className="mb-5 rounded-2xl bg-gradient-to-r from-emerald-950/90 via-obsidian-800 to-obsidian-900 border border-doom-400/50 p-4 sm:p-5 shadow-2xl space-y-4"
    >
      {/* Discreet persistence notice ONLY when running on Render free tier without Turso */}
      {!isSoloMode && health?.ephemeralWarning === true && (
        <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-400/40 text-amber-200 text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <span>
            <strong>Armazenamento temporário no Render:</strong> configure{' '}
            <code className="text-amber-100">TURSO_DATABASE_URL</code> para persistência automática
            ou baixe um backup JSON ao final da call.
          </span>
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-doom-400/15 border border-doom-400/40 flex items-center justify-center text-doom-400 font-bold text-lg shrink-0">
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
            <p className="text-xs text-slate-400">
              Comande votações, trava de progresso, filmes extras e backup da sala.
            </p>
          </div>
        </div>

        {/* Voting & Lock controls */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-obsidian-950/80 border border-slate-700 text-xs text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={blindChoice}
              onChange={(e) => setBlindChoice(e.target.checked)}
              className="accent-emerald-500"
            />
            <EyeOff className="w-3.5 h-3.5 text-emerald-400" />
            🎭 Voto Secreto
          </label>

          <button
            type="button"
            disabled={votingStatus === 'open'}
            onClick={() => void openVoting({ blind: blindChoice, resetExistingVotes: false })}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-doom-400 disabled:opacity-45 disabled:cursor-not-allowed text-obsidian-950 text-xs font-bold uppercase tracking-wider transition cursor-pointer"
          >
            Abrir Votação
          </button>

          <button
            type="button"
            disabled={votingStatus !== 'open'}
            onClick={() => void revealVoting()}
            className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-45 disabled:cursor-not-allowed text-obsidian-950 text-xs font-bold uppercase tracking-wider transition cursor-pointer"
          >
            Revelar Vencedor
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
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
              className="px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
            >
              Confirmar Reset?
            </button>
          )}
        </div>
      </div>

      {/* Room Management Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-white/10">
        <div className="flex flex-wrap items-center gap-2">
          {!isSoloMode && (
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-obsidian-950/80 border border-slate-700 text-xs text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={room.settings.lockProgress}
                onChange={(e) =>
                  void updateSettings({ lockProgress: e.target.checked })
                }
                className="accent-emerald-500"
              />
              <Lock className="w-3.5 h-3.5 text-amber-300" />
              Travar Progresso
            </label>
          )}

          <button
            type="button"
            onClick={() => setAddMovieOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar Filme
          </button>

          <button
            type="button"
            onClick={() => setShowDateConfig((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5" />
            Título & Data Alvo
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Backup JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Novo Convite
            </button>
          )}
          {!isSoloMode && (
            <button
              type="button"
              onClick={() => void hostLeave()}
              className="px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-red-500/15 border border-slate-700 hover:border-red-500/40 text-slate-300 hover:text-red-300 text-xs font-semibold transition cursor-pointer"
            >
              Sair do Modo Host
            </button>
          )}
        </div>
      </div>

      {showDateConfig && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-white/10">
          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Título da sala"
            className="px-3 py-2 rounded-lg bg-obsidian-950 border border-slate-700 text-xs text-white focus:border-emerald-400 focus:outline-none"
          />
          <input
            type="text"
            value={targetDateInput}
            onChange={(e) => setTargetDateInput(e.target.value)}
            placeholder="2026-12-18T00:00:00-03:00"
            className="px-3 py-2 rounded-lg bg-obsidian-950 border border-slate-700 text-xs text-white focus:border-emerald-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleSaveRoomMeta()}
            className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-doom-400 text-obsidian-950 text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            Salvar Configurações
          </button>
        </div>
      )}

      <CustomMovieModal open={addMovieOpen} onClose={() => setAddMovieOpen(false)} />
    </section>
  );
}
