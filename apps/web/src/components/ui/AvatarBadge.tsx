import type { Participant } from '@doomsday/shared';

interface AvatarBadgeProps {
  participant: Participant;
  isMe?: boolean;
}

export function AvatarBadge({ participant, isMe = false }: AvatarBadgeProps) {
  const initial = participant.nickname.trim().charAt(0).toUpperCase() || '?';
  const online = participant.online !== false;

  return (
    <div
      title={`${participant.nickname}${participant.isHost ? ' (Host)' : ''}${online ? ' • Online' : ' • Offline'}`}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs transition ${
        participant.isHost
          ? 'bg-emerald-500/15 border-doom-400/45 text-emerald-200'
          : 'bg-obsidian-950/90 border-slate-700/80 text-slate-200'
      } ${online ? 'opacity-100' : 'opacity-55'}`}
    >
      <span
        className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-obsidian-950 shrink-0"
        style={{ backgroundColor: participant.avatarColor }}
      >
        {initial}
      </span>
      <span className="max-w-[96px] truncate font-medium">
        {participant.nickname}
        {isMe ? ' (Você)' : ''}
      </span>
      {participant.isHost && (
        <span className="text-amber-300 text-xs leading-none" aria-label="Host">
          ♛
        </span>
      )}
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
          online ? 'bg-doom-400' : 'bg-slate-600'
        }`}
      />
    </div>
  );
}
