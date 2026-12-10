import { useEffect, useState, type FormEvent } from 'react';
import { Dices, Server, Sparkles } from 'lucide-react';
import { generateRoomCode, sanitizeRoomCode } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';
import { Modal } from '../../components/ui/Modal';

export function LobbyModal() {
  const {
    lobbyOpen,
    lobbyCancelable,
    lobbyInitialTab,
    lobbyPrefillCode,
    closeLobbyModal,
    backendReachable,
    endpointConfig,
    updateBackendApiUrl,
    createRoom,
    joinRoom,
    enterSoloMode,
    room,
  } = useRoom();

  const [tab, setTab] = useState<'create' | 'join'>(lobbyInitialTab);
  const [nickname, setNickname] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [hostPin, setHostPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showApiConfig, setShowApiConfig] = useState(false);
  const [apiInput, setApiInput] = useState(endpointConfig.apiBaseUrl);
  const [testingApi, setTestingApi] = useState(false);

  useEffect(() => {
    if (!lobbyOpen) return;
    setTab(lobbyInitialTab);
    if (lobbyPrefillCode) {
      setRoomCode(lobbyPrefillCode);
    }
    setError(null);
  }, [lobbyInitialTab, lobbyOpen, lobbyPrefillCode]);

  if (!lobbyOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedNick = nickname.trim();
    if (!trimmedNick) {
      setError('Digite seu apelido na call.');
      return;
    }

    if (tab === 'create') {
      if (!/^\d{4,6}$/.test(hostPin.trim())) {
        setError('O PIN do Host deve ter 4 a 6 dígitos numéricos.');
        return;
      }
      setSubmitting(true);
      try {
        const sanitized = sanitizeRoomCode(roomCode);
        await createRoom({
          ...(sanitized ? { code: sanitized } : {}),
          nickname: trimmedNick,
          hostPin: hostPin.trim(),
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao criar sala.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const sanitized = sanitizeRoomCode(roomCode);
    if (!sanitized || sanitized.length < 2) {
      setError('Informe o código da sala (ex: DOOM-616).');
      return;
    }
    setSubmitting(true);
    try {
      await joinRoom({ code: sanitized, nickname: trimmedNick });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar na sala.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveApi = async () => {
    setTestingApi(true);
    try {
      await updateBackendApiUrl(apiInput);
    } finally {
      setTestingApi(false);
    }
  };

  return (
    <Modal
      open={lobbyOpen}
      onClose={lobbyCancelable ? closeLobbyModal : undefined}
      hideCloseButton={!lobbyCancelable}
      maxWidthClass="max-w-md"
    >
      <div className="text-center mb-5">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold uppercase tracking-widest mb-3">
          <span
            className={`w-2 h-2 rounded-full ${
              backendReachable ? 'bg-doom-400 animate-pulse' : 'bg-amber-400'
            }`}
          />
          {backendReachable ? 'Sincronização ao Vivo' : 'Servidor Offline / Estático'}
        </div>

        {/* Render h1 only when no active room Hero is on screen to guarantee strictly single <h1> */}
        {!room ? (
          <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-wide text-white">
            Maratona Doomsday
          </h1>
        ) : (
          <h2 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-wide text-white">
            Trocar Sala
          </h2>
        )}
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Crie uma sala como Host para comandar a call ou entre na sala dos seus amigos sem precisar de cadastro.
        </p>
      </div>

      {/* Role tablist for Create / Join */}
      <div
        role="tablist"
        aria-label="Modo de entrada"
        className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-obsidian-950 border border-slate-800 mb-5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'create'}
          onClick={() => {
            setTab('create');
            setError(null);
          }}
          className={`py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
            tab === 'create'
              ? 'bg-emerald-500 text-obsidian-950'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Criar Sala
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'join'}
          onClick={() => {
            setTab('join');
            setError(null);
          }}
          className={`py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition cursor-pointer ${
            tab === 'join'
              ? 'bg-emerald-500 text-obsidian-950'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Entrar na Sala
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="lobby-nickname"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
          >
            Seu Apelido na Call
          </label>
          <input
            id="lobby-nickname"
            type="text"
            maxLength={40}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="Ex: Victor, Stark, Wanda..."
            className="w-full px-4 py-3 rounded-xl bg-obsidian-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-white text-sm placeholder-slate-500"
          />
        </div>

        <div>
          <label
            htmlFor="lobby-room-code"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
          >
            Código da Sala {tab === 'create' && <span className="text-slate-500">(opcional)</span>}
          </label>
          <div className="flex gap-2">
            <input
              id="lobby-room-code"
              type="text"
              maxLength={16}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="Ex: DOOM-616"
              className="flex-1 min-w-0 px-4 py-3 rounded-xl bg-obsidian-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-emerald-300 font-display tracking-widest uppercase text-base placeholder-slate-500"
            />
            {tab === 'create' && (
              <button
                type="button"
                onClick={() => setRoomCode(generateRoomCode())}
                title="Gerar código aleatório"
                className="inline-flex items-center gap-1.5 px-3 py-3 rounded-xl bg-obsidian-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer shrink-0"
              >
                <Dices className="w-4 h-4" />
                Gerar
              </button>
            )}
          </div>
        </div>

        {tab === 'create' && (
          <div>
            <label
              htmlFor="lobby-pin"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
            >
              PIN do Host (4 a 6 dígitos)
            </label>
            <input
              id="lobby-pin"
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={hostPin}
              onChange={(e) => setHostPin(e.target.value)}
              placeholder="Ex: 2026"
              className="w-full px-4 py-3 rounded-xl bg-obsidian-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-white tracking-[0.3em] text-sm placeholder-slate-500"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Validado com segurança no servidor para controlar votações, sessão de play e progresso.
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-400 font-medium bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || !backendReachable}
          className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-doom-400 disabled:opacity-50 disabled:cursor-not-allowed text-obsidian-950 font-display text-lg font-bold uppercase tracking-wider transition shadow-lg shadow-emerald-950/60 cursor-pointer"
        >
          {submitting
            ? 'Conectando...'
            : tab === 'create'
              ? 'Criar Sala'
              : 'Entrar na Sala'}
        </button>
      </form>

      {/* Solo/Demo Fallback & Backend Config */}
      <div className="mt-4 pt-4 border-t border-slate-800/80 space-y-2.5">
        {!backendReachable && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
            <p>
              Nenhum servidor multiplayer está ativo neste endereço agora. Você pode usar o{' '}
              <strong>Modo Solo / Demo</strong> salvo localmente ou apontar a URL do servidor abaixo.
            </p>
            <button
              type="button"
              onClick={() => enterSoloMode(nickname)}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-obsidian-950 font-bold uppercase tracking-wider text-xs transition cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              Continuar no Modo Solo / Demo
            </button>
          </div>
        )}

        {backendReachable && (
          <button
            type="button"
            onClick={() => enterSoloMode(nickname)}
            className="w-full py-2 rounded-lg text-xs text-slate-400 hover:text-emerald-300 transition cursor-pointer"
          >
            Ou testar agora no Modo Solo local
          </button>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <button
            type="button"
            onClick={() => setShowApiConfig((v) => !v)}
            className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <Server className="w-3.5 h-3.5" />
            {showApiConfig ? 'Ocultar servidor' : 'Configurar URL do Servidor'}
          </button>
          {lobbyCancelable && (
            <button
              type="button"
              onClick={closeLobbyModal}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              Cancelar
            </button>
          )}
        </div>

        {showApiConfig && (
          <div className="flex gap-2 pt-1">
            <input
              type="url"
              value={apiInput}
              onChange={(e) => setApiInput(e.target.value)}
              placeholder="https://seu-servidor.onrender.com"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-obsidian-950 border border-slate-700 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={testingApi}
              onClick={() => void handleSaveApi()}
              className="px-3 py-2 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/30 cursor-pointer shrink-0"
            >
              {testingApi ? '...' : 'Conectar'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
