import { useEffect, useState, type FormEvent } from 'react';
import { Dices, RefreshCw, Sparkles } from 'lucide-react';
import { generateRoomCode, sanitizeRoomCode } from '@doomsday/shared';
import { ApiClientError } from '../../api/httpClient';
import { useRoom } from '../../store/RoomContext';
import { Modal } from '../../components/ui/Modal';

export function LobbyModal() {
  const {
    lobbyOpen,
    lobbyCancelable,
    lobbyInitialTab,
    lobbyPrefillCode,
    closeLobbyModal,
    checkingBackend,
    backendReachable,
    availableRooms,
    loadingRooms,
    refreshAvailableRooms,
    retryBackendCheck,
    createRoom,
    joinRoom,
    hasSavedRoomSession,
    reenterSavedRoom,
    enterSoloMode,
    room,
  } = useRoom();

  const [tab, setTab] = useState<'create' | 'join'>(lobbyInitialTab);
  const [nickname, setNickname] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [hostPin, setHostPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingConflictCode, setExistingConflictCode] = useState<string | null>(null);

  useEffect(() => {
    if (!lobbyOpen) return;
    setTab(lobbyInitialTab);
    if (lobbyPrefillCode) {
      setRoomCode(lobbyPrefillCode);
    }
    setError(null);
    setExistingConflictCode(null);
  }, [lobbyInitialTab, lobbyOpen, lobbyPrefillCode]);

  if (!lobbyOpen) return null;

  const handleEnterConflictAsHost = async () => {
    if (!existingConflictCode) return;
    setError(null);
    const trimmedNick = nickname.trim();
    if (!trimmedNick) {
      setError('Digite seu apelido na call.');
      return;
    }
    const trimmedPin = hostPin.trim();
    if (trimmedPin.length > 0 && !/^\d{4,6}$/.test(trimmedPin)) {
      setError('O PIN do Host deve ter 4 a 6 dígitos numéricos.');
      return;
    }
    setSubmitting(true);
    try {
      await joinRoom({
        code: existingConflictCode,
        nickname: trimmedNick,
        ...(trimmedPin ? { hostPin: trimmedPin } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar na sala.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setExistingConflictCode(null);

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
      const sanitized = sanitizeRoomCode(roomCode);
      setSubmitting(true);
      try {
        await createRoom({
          ...(sanitized ? { code: sanitized } : {}),
          nickname: trimmedNick,
          hostPin: hostPin.trim(),
        });
      } catch (err) {
        if (err instanceof ApiClientError && err.code === 'ROOM_ALREADY_EXISTS' && sanitized) {
          setExistingConflictCode(sanitized);
        }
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
    const trimmedPin = hostPin.trim();
    if (trimmedPin.length > 0 && !/^\d{4,6}$/.test(trimmedPin)) {
      setError('O PIN do Host deve ter 4 a 6 dígitos numéricos (ou deixe vazio para convidado).');
      return;
    }
    setSubmitting(true);
    try {
      await joinRoom({
        code: sanitized,
        nickname: trimmedNick,
        ...(trimmedPin ? { hostPin: trimmedPin } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar na sala.');
    } finally {
      setSubmitting(false);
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
              backendReachable || checkingBackend ? 'bg-doom-400 animate-pulse' : 'bg-amber-400'
            }`}
          />
          {backendReachable
            ? 'Sincronização ao Vivo'
            : checkingBackend
              ? 'Conectando ao servidor...'
              : 'Servidor Indisponível'}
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
            setExistingConflictCode(null);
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
            setExistingConflictCode(null);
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
              onChange={(e) => {
                setRoomCode(e.target.value.toUpperCase());
                setExistingConflictCode(null);
              }}
              placeholder="Ex: DOOM-616"
              className="flex-1 min-w-0 px-4 py-3 rounded-xl bg-obsidian-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-emerald-300 font-display tracking-widest uppercase text-base placeholder-slate-500"
            />
            {tab === 'create' && (
              <button
                type="button"
                onClick={() => {
                  setRoomCode(generateRoomCode());
                  setExistingConflictCode(null);
                }}
                title="Gerar código aleatório"
                className="inline-flex items-center gap-1.5 px-3 py-3 rounded-xl bg-obsidian-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer shrink-0"
              >
                <Dices className="w-4 h-4" />
                Gerar
              </button>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="lobby-pin"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
          >
            {tab === 'create' ? (
              'PIN do Host (4 a 6 dígitos)'
            ) : (
              <>
                PIN do Host <span className="text-slate-500">(opcional)</span>
              </>
            )}
          </label>
          <input
            id="lobby-pin"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={hostPin}
            onChange={(e) => setHostPin(e.target.value)}
            placeholder={tab === 'create' ? 'Ex: 2026' : 'Só se você for o Host'}
            className="w-full px-4 py-3 rounded-xl bg-obsidian-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-white tracking-[0.3em] text-sm placeholder-slate-500 placeholder:tracking-normal"
          />
          <p className="text-[11px] text-slate-500 mt-1">
            {tab === 'create'
              ? 'Validado com segurança no servidor para controlar votações, sessão de play e progresso.'
              : 'Deixe em branco para entrar como convidado ou digite o PIN para entrar como Host.'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="text-xs text-red-400 font-medium bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 space-y-2"
          >
            <p>{error}</p>
            {tab === 'create' && existingConflictCode && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleEnterConflictAsHost()}
                className="w-full py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-semibold text-xs transition cursor-pointer disabled:opacity-50"
              >
                Entrar na sala {existingConflictCode} como Host
              </button>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || (!checkingBackend && !backendReachable)}
          className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-doom-400 disabled:opacity-50 disabled:cursor-not-allowed text-obsidian-950 font-display text-lg font-bold uppercase tracking-wider transition shadow-lg shadow-emerald-950/60 cursor-pointer"
        >
          {submitting
            ? 'Conectando...'
            : tab === 'create'
              ? 'Criar Sala'
              : 'Entrar na Sala'}
        </button>
      </form>

      {tab === 'join' && backendReachable && (
        <div className="mt-4 pt-4 border-t border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Salas criadas
            </span>
            <button
              type="button"
              onClick={() => void refreshAvailableRooms()}
              disabled={loadingRooms}
              aria-label="Atualizar lista"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-emerald-300 hover:bg-slate-800/60 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${loadingRooms ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>

          {loadingRooms && availableRooms.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">Carregando...</p>
          ) : availableRooms.length === 0 ? (
            <p className="text-xs text-slate-500 py-1">
              Nenhuma sala criada ainda — crie a primeira na aba Criar Sala.
            </p>
          ) : (
            <div className="max-h-40 overflow-y-auto space-y-1.5 pr-0.5">
              {availableRooms.map((item) => {
                const isSelected = sanitizeRoomCode(roomCode) === item.code;
                const hasSaved = hasSavedRoomSession(item.code);
                return (
                  <button
                    key={item.code}
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      setError(null);
                      setExistingConflictCode(null);
                      if (hasSaved) {
                        setSubmitting(true);
                        try {
                          const ok = await reenterSavedRoom(item.code);
                          if (ok) return;
                        } finally {
                          setSubmitting(false);
                        }
                      }
                      setRoomCode(item.code);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer disabled:opacity-60 ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-400/60'
                        : 'bg-obsidian-950/90 hover:bg-slate-800/70 border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-display text-sm font-bold tracking-wider text-emerald-300 truncate">
                          {item.code}
                        </span>
                        {hasSaved && (
                          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
                            Reentrar
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {item.watchedCount}/{item.totalMovies} vistos
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-300">
                      {item.onlineCount > 0
                        ? `${item.onlineCount} online`
                        : `${item.participantCount} membro${item.participantCount === 1 ? '' : 's'}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!checkingBackend && !backendReachable && (
        <div className="mt-4 pt-4 border-t border-slate-800/80">
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
            <p>
              O servidor multiplayer não respondeu ainda (pode estar acordando ou offline). Tente
              novamente ou continue no <strong>Modo Solo / Demo</strong>.
            </p>
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => void retryBackendCheck()}
                className="w-full py-2 px-3 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-emerald-300 font-semibold text-xs transition cursor-pointer"
              >
                Tentar conectar novamente
              </button>
              <button
                type="button"
                onClick={() => enterSoloMode(nickname)}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-obsidian-950 font-bold uppercase tracking-wider text-xs transition cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Continuar no Modo Solo / Demo
              </button>
            </div>
          </div>
        </div>
      )}

      {lobbyCancelable && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={closeLobbyModal}
            className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}
    </Modal>
  );
}
