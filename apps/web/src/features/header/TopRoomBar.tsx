import { lazy, memo, Suspense, useMemo, useState } from 'react';
import { Activity, Copy, Shield, Trophy } from 'lucide-react';
import { useRoom } from '../../store/RoomContext';
import { AvatarBadge } from '../../components/ui/AvatarBadge';

const HostAuthModal = lazy(() =>
  import('./HostAuthModal').then((m) => ({ default: m.HostAuthModal }))
);

export const TopRoomBar = memo(function TopRoomBar({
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

  const participants = room?.participants;
  const sortedParticipants = useMemo(() => {
    if (!participants) return [];
    return [...participants].sort((a, b) => {
      const aOn = a.online !== false ? 1 : 0;
      const bOn = b.online !== false ? 1 : 0;
      if (bOn !== aOn) return bOn - aOn;
      if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
      return a.nickname.localeCompare(b.nickname);
    });
  }, [participants]);

  if (!room) return null;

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
    ? 'bg-sky-400'
    : wsStatus === 'connected'
      ? 'bg-crimson-400 animate-pulse'
      : 'bg-zinc-400 animate-pulse';

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 mb-4 px-3.5 sm:px-4 py-3 rounded-2xl glass-panel border border-rose-500/25">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`} />
            <span className="text-xs uppercase tracking-wider text-zinc-400 font-semibold">
              Sala:
            </span>
            <span className="font-display text-sm sm:text-base font-bold tracking-widest text-rose-200 bg-obsidian-950 px-2.5 py-0.5 rounded-lg border border-rose-500/35">
              {room.code}
            </span>
          </div>

          {!isSoloMode && wsStatus === 'reconnecting' && (
            <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] font-semibold animate-pulse">
              Reconectando...
            </span>
          )}

          {isSoloMode && (
            <span className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-200 text-[11px] font-semibold">
              Modo Solo / Demo
            </span>
          )}

          {!isSoloMode && me?.isHost && (
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs font-semibold transition cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar Convite
            </button>
          )}

          <button
            type="button"
            onClick={openSwitchRoomModal}
            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200 text-xs font-semibold transition cursor-pointer"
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
              <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-zinc-700 text-[11px] font-bold text-zinc-300">
                +{overflowCount}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenPodium}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-600/80 text-yellow-300 text-xs font-semibold transition cursor-pointer"
          >
            <Trophy className="w-3.5 h-3.5" />
            Pódio
          </button>

          <button
            type="button"
            onClick={onToggleFeed}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200 text-xs font-semibold transition cursor-pointer"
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
                  ? 'bg-rose-500/20 hover:bg-rose-500/30 border border-crimson-400/55 text-rose-100'
                  : 'bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              {me?.isHost ? '♛ Painel do Host' : 'Modo Host'}
            </button>
          )}
        </div>
      </header>

      {hostAuthOpen && (
        <Suspense fallback={null}>
          <HostAuthModal open={hostAuthOpen} onClose={() => setHostAuthOpen(false)} />
        </Suspense>
      )}
    </>
  );
});
