import { useState } from 'react';
import { Activity, Copy, Shield, Trophy } from 'lucide-react';
import { useRoom } from '../../store/RoomContext';
import { AvatarBadge } from '../../components/ui/AvatarBadge';
import { HostAuthModal } from './HostAuthModal';

export function TopRoomBar({
  onOpenPodium,
  onToggleFeed,
  hostPanelExpanded,
  onToggleHostPanel,
}: {
  onOpenPodium: () => void;
  onToggleFeed: () => void;
  hostPanelExpanded: boolean;
  onToggleHostPanel: () => void;
}) {
  const {
    room,
    me,
    isSoloMode,
    wsStatus,
    openSwitchRoomModal,
    ensureInviteKey,
    showToast,
  } = useRoom();
  const [hostAuthOpen, setHostAuthOpen] = useState(false);

  if (!room) return null;

  const sortedParticipants = [...room.participants].sort((a, b) => {
    const aOn = a.online !== false ? 1 : 0;
    const bOn = b.online !== false ? 1 : 0;
    if (bOn !== aOn) return bOn - aOn;
    if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
    return a.nickname.localeCompare(b.nickname);
  });
  const visibleParticipants = sortedParticipants.slice(0, 6);
  const overflowCount = Math.max(0, sortedParticipants.length - visibleParticipants.length);

  const handleCopyInvite = async () => {
    try {
      const key = await ensureInviteKey();
      const url = new URL(window.location.href);
      url.searchParams.set('sala', room.code);
      if (key) {
        url.searchParams.set('convite', key);
      } else {
        url.searchParams.delete('convite');
      }
      await navigator.clipboard.writeText(url.toString());
      showToast('Link de convite privado copiado!', 'success');
    } catch {
      showToast(`Compartilhe o código da sala: ${room.code}`, 'info');
    }
  };

  const dotClass = isSoloMode
    ? 'bg-amber-400'
    : wsStatus === 'connected'
      ? 'bg-doom-400 animate-pulse'
      : 'bg-amber-400 animate-pulse';

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 mb-4 px-3.5 sm:px-4 py-3 rounded-2xl glass-panel border border-emerald-500/20">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`} />
            <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold">
              Sala:
            </span>
            <span className="font-display text-sm sm:text-base font-bold tracking-widest text-emerald-300 bg-obsidian-950 px-2.5 py-0.5 rounded-lg border border-emerald-500/30">
              {room.code}
            </span>
          </div>

          {isSoloMode && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px] font-semibold">
              Modo Solo / Demo
            </span>
          )}

          {!isSoloMode && me?.isHost && (
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-semibold transition cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar Convite
            </button>
          )}

          <button
            type="button"
            onClick={openSwitchRoomModal}
            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
          >
            Trocar Sala
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 flex-wrap" aria-label="Participantes da sala">
            {visibleParticipants.map((p) => (
              <AvatarBadge key={p.id} participant={p} isMe={p.id === me?.id} />
            ))}
            {overflowCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-slate-700 text-[11px] font-bold text-slate-300">
                +{overflowCount}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenPodium}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-amber-400/35 text-amber-300 text-xs font-semibold transition cursor-pointer"
          >
            <Trophy className="w-3.5 h-3.5" />
            Pódio
          </button>

          <button
            type="button"
            onClick={onToggleFeed}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5" />
            Feed da Sala
          </button>

          {!isSoloMode && (
            <button
              type="button"
              aria-expanded={me?.isHost ? hostPanelExpanded : undefined}
              onClick={() =>
                me?.isHost ? onToggleHostPanel() : setHostAuthOpen(true)
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                me?.isHost
                  ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-doom-400/50 text-doom-400'
                  : 'bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              {me?.isHost ? '♛ Painel do Host' : 'Modo Host'}
            </button>
          )}
        </div>
      </header>

      <HostAuthModal open={hostAuthOpen} onClose={() => setHostAuthOpen(false)} />
    </>
  );
}
