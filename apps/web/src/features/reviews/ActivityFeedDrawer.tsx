import { Activity } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { useRoom } from '../../store/RoomContext';

export function ActivityFeedDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { room } = useRoom();
  if (!room) return null;

  return (
    <Modal open={open} onClose={onClose} title="Feed da Sala" maxWidthClass="max-w-md">
      <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
        {room.activity.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">
            Nenhuma atividade recente ainda.
          </p>
        ) : (
          room.activity.map((evt) => (
            <div
              key={evt.id}
              className="flex items-start gap-2.5 p-2.5 rounded-xl bg-obsidian-950/90 border border-slate-800 text-xs"
            >
              <Activity className="w-3.5 h-3.5 text-doom-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-slate-200 break-words">{evt.summary}</p>
                <span className="text-[10px] text-slate-500">
                  {new Date(evt.createdAt).toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}
