import { memo, useEffect, useRef, useState } from 'react';
import { REACTION_EMOJIS, type ReactionEmoji } from '@doomsday/shared';
import { Volume2, VolumeX } from 'lucide-react';
import { usePageVisible } from '../../hooks/usePageVisible';
import { useReactions, useRoom } from '../../store/RoomContext';

export const FloatingReactions = memo(function FloatingReactions() {
  const { sendReaction, room } = useRoom();
  const { floatingReactions, reactionsMuted, setReactionsMuted } = useReactions();
  const pageVisible = usePageVisible();
  const [poppedEmoji, setPoppedEmoji] = useState<string | null>(null);
  const popTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (popTimerRef.current !== null) {
        window.clearTimeout(popTimerRef.current);
      }
    };
  }, []);

  if (!room) return null;

  const handleReact = (emoji: ReactionEmoji) => {
    setPoppedEmoji(null);
    window.requestAnimationFrame(() => {
      setPoppedEmoji(emoji);
    });
    if (popTimerRef.current !== null) {
      window.clearTimeout(popTimerRef.current);
    }
    popTimerRef.current = window.setTimeout(() => {
      setPoppedEmoji(null);
    }, 260);
    sendReaction(emoji);
  };

  return (
    <>
      {/* Live floating emojis overlay spanning full viewport */}
      {pageVisible && !reactionsMuted && floatingReactions.length > 0 && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-[70] overflow-hidden"
        >
          {floatingReactions.map((item) => (
            <div
              key={item.id}
              style={{ left: `${item.xPercent}%`, bottom: '10%' }}
              className="absolute reaction-float flex flex-col items-center"
            >
              <span className="text-4xl sm:text-5xl drop-shadow-[0_6px_16px_rgba(0,0,0,0.65)]">
                {item.emoji}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-black/85 border border-rose-500/40 text-[10px] text-rose-100 font-semibold whitespace-nowrap shadow">
                {item.byName}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Compact reaction bar always accessible during call */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl glass-panel border border-zinc-800/80">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mr-1">
            Reações ao vivo:
          </span>
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleReact(emoji)}
              aria-label={`Enviar reação ${emoji}`}
              className={`w-9 h-9 rounded-xl bg-obsidian-950 hover:bg-rose-500/20 border border-zinc-700 hover:border-rose-500/50 text-lg flex items-center justify-center transition active:scale-90 cursor-pointer ${
                poppedEmoji === emoji ? 'btn-pop border-crimson-400/70 bg-rose-500/20' : ''
              }`}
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
              ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
              : 'bg-obsidian-950 border-zinc-700 text-zinc-300 hover:text-white'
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
});
