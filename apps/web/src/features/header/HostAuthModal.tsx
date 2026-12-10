import { useState, type FormEvent } from 'react';
import { useRoom } from '../../store/RoomContext';
import { Modal } from '../../components/ui/Modal';

export function HostAuthModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { room, hostAuth } = useRoom();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{4,6}$/.test(pin.trim())) {
      setError('Digite o PIN numérico de 4 a 6 dígitos.');
      return;
    }
    setLoading(true);
    try {
      await hostAuth(pin.trim());
      setPin('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN inválido.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Autenticar Modo Host" maxWidthClass="max-w-sm">
      <p className="text-xs text-slate-400 mb-4">
        Digite o PIN definido ao criar a sala{' '}
        <strong className="text-emerald-300">{room?.code ?? '---'}</strong> para assumir o
        controle.
      </p>
      <form onSubmit={handleSubmit} className="space-y-3">
        <input
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="PIN do Host"
          aria-label="PIN do Host"
          className="w-full px-4 py-3 rounded-xl bg-obsidian-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-white tracking-[0.3em] text-sm"
        />
        {error && <p className="text-xs text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-doom-400 text-obsidian-950 font-display text-base font-bold uppercase tracking-wider transition cursor-pointer"
        >
          {loading ? 'Validando...' : 'Ativar Modo Host'}
        </button>
      </form>
    </Modal>
  );
}
