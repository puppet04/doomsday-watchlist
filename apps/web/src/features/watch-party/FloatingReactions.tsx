import { REACTION_EMOJIS } from '@doomsday/shared';
import { Volume2, VolumeX } from 'lucide-react';
import { useRoom } from '../../store/RoomContext';

export function FloatingReactions() {
  const {
    floatingReactions,
    reactionsMuted,
    setReactionsMuted,
    sendReaction,
    room,
  } = useRoom();

  if (!room) return null;

  return (
    <>
      {/* Live floating emojis overlay */}
      {!reactionsMuted && floatingReactions.length > 0 && (
        <div
          aria-hidden="true"
          className="fixed inset-x-0 bottom-20 top-24 pointer-events-none z-[60] overflow-hidden"
        >
          {floatingReactions.map((item) => (
            <div
              key={item.id}
              style={{ left: `${item.xPercent}%` }}
              className="absolute bottom-0 reaction-float flex flex-col items-center"
            >
              <span className="text-3xl sm:text-4xl drop-shadow-lg">{item.emoji}</span>
              <span className="px-2 py-0.5 rounded-full bg-black/75 text-[10px] text-emerald-200 font-semibold whitespace-nowrap">
                {item.byName}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Compact reaction bar always accessible during call */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl glass-panel border border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
            Reações ao vivo:
          </span>
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => sendReaction(emoji)}
              aria-label={`Enviar reação ${emoji}`}
              className="w-8 h-8 rounded-lg bg-obsidian-950 hover:bg-emerald-500/20 border border-slate-700 hover:border-emerald-500/50 text-base flex items-center justify-center transition active:scale-95 cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setReactionsMuted(!reactionsMuted)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
            reactionsMuted
              ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
              : 'bg-obsidian-950 border-slate-700 text-slate-300 hover:text-white'
          }`}
        >
          {reactionsMuted ? (
            <>
              <VolumeX className="w-3.5 h-3.5" />
              Reações silenciadas
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5" />
              Silenciar reações
            </>
          )}
        </button>
      </div>
    </>
  );
}
