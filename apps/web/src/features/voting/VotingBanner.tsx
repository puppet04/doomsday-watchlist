import { Play, Presentation, Shuffle, Sparkles } from 'lucide-react';
import { formatDuration, getMovieMinutes } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';

export function VotingBanner() {
  const {
    room,
    me,
    tiebreakAnimation,
    jumpToMovieSlide,
    tiebreakVoting,
    startWatchSession,
  } = useRoom();

  if (!room) return null;

  const { voting, movies, lokiMode } = room;

  if (voting.status === 'closed') {
    return (
      <div className="mb-6 rounded-2xl glass-panel border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-xl bg-obsidian-950 border border-slate-700 flex items-center justify-center text-slate-400 text-base shrink-0">
            ⏳
          </span>
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Votação Fechada
            </div>
            <div className="text-xs text-slate-400">
              {me?.isHost
                ? 'Clique em "Abrir Votação" no Painel do Host quando quiser iniciar a rodada.'
                : 'Aguardando o Host abrir a votação para o próximo filme da call.'}
            </div>
          </div>
        </div>
        {voting.totalVotes > 0 && (
          <span className="text-xs text-slate-400">
            {voting.totalVotes} voto(s) da rodada anterior
          </span>
        )}
      </div>
    );
  }

  if (voting.status === 'open') {
    const top3 = (voting.tallies ?? []).slice(0, 3);

    return (
      <div className="mb-6 rounded-2xl bg-gradient-to-r from-emerald-950/85 via-obsidian-800 to-obsidian-900 border border-doom-400/50 p-4 sm:p-5 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-doom-400/20 border border-doom-400/50 flex items-center justify-center text-doom-400 text-lg shrink-0 pulse-doom">
              {voting.blind ? '🎭' : '★'}
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-doom-400">
                {voting.blind
                  ? '🎭 Votação Secreta Aberta • Placar Oculto Até Revelar'
                  : 'Votação Aberta ao Vivo • Escolha 1 título abaixo'}
              </div>
              <div className="text-sm text-slate-200 mt-0.5">
                <strong>{voting.totalVotes}</strong>{' '}
                {voting.totalVotes === 1 ? 'voto registrado' : 'votos registrados'}
                {voting.votedParticipantNames.length > 0 && (
                  <span className="text-slate-400">
                    {' '}
                    ({voting.votedParticipantNames.join(', ')})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {voting.blind ? (
              <span className="px-3 py-1.5 rounded-xl bg-obsidian-950/90 border border-emerald-500/30 text-xs text-emerald-300 font-medium">
                {voting.myVotedMovieId
                  ? `Seu voto secreto foi computado (${
                      movies.find((m) => m.id === voting.myVotedMovieId)?.shortTitle ?? ''
                    })`
                  : 'Vote em qualquer card abaixo — ninguém vê seu voto!'}
              </span>
            ) : top3.length === 0 ? (
              <span className="text-xs text-slate-400 italic">
                Nenhum voto ainda. Seja o primeiro!
              </span>
            ) : (
              top3.map((item, idx) => {
                const movie = movies.find((m) => m.id === item.movieId);
                if (!movie) return null;
                return (
                  <div
                    key={item.movieId}
                    className="px-3 py-1.5 rounded-xl bg-obsidian-950/90 border border-emerald-500/30 text-xs flex items-center gap-2"
                  >
                    <span className="font-display font-bold text-doom-400">#{idx + 1}</span>
                    <span className="text-white font-semibold truncate max-w-[150px]">
                      {movie.shortTitle}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                      {item.count}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  // status === 'revealed'
  const winnerMovie = voting.winnerMovieId
    ? movies.find((m) => m.id === voting.winnerMovieId)
    : undefined;
  const tiedMovies = voting.tiedMovieIds
    .map((id) => movies.find((m) => m.id === id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  if (tiebreakAnimation && !tiebreakAnimation.settled) {
    const activeMovie = movies.find((m) => m.id === tiebreakAnimation.activeMovieId);
    return (
      <div className="mb-6 rounded-2xl bg-gradient-to-r from-amber-950/80 via-obsidian-800 to-emerald-950/80 border-2 border-amber-400 p-5 shadow-2xl text-center">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-300 mb-1">
          <Sparkles className="w-4 h-4 animate-spin" />
          Sorteando Desempate ao Vivo...
        </div>
        <div className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
          {activeMovie ? `#${activeMovie.order} ${activeMovie.title}` : '...'}
        </div>
      </div>
    );
  }

  if (winnerMovie) {
    const tally = voting.tallies?.find((t) => t.movieId === winnerMovie.id);
    const runtime = formatDuration(getMovieMinutes(winnerMovie, lokiMode));

    return (
      <div className="mb-6 rounded-2xl bg-gradient-to-r from-amber-950/60 via-obsidian-800 to-emerald-950/60 border border-amber-400/50 p-5 shadow-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-400/60 flex items-center justify-center text-amber-300 text-2xl shrink-0">
              🏆
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                Vencedor Oficial da Rodada
              </div>
              <div className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
                #{winnerMovie.order} {winnerMovie.title}
              </div>
              <div className="text-xs text-slate-300 mt-0.5">
                {tally
                  ? `${tally.count} voto(s) (${tally.voterNames.join(', ')})`
                  : 'Definido no desempate'}{' '}
                • {runtime}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => jumpToMovieSlide(winnerMovie.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-obsidian-950 font-bold text-xs uppercase tracking-wider transition cursor-pointer"
            >
              <Presentation className="w-4 h-4" />
              Abrir nos Slides
            </button>
            {me?.isHost && (
              <button
                type="button"
                onClick={() => void startWatchSession(winnerMovie.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-doom-400 text-obsidian-950 font-bold text-xs uppercase tracking-wider transition cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Assistir Agora
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (tiedMovies.length >= 2) {
    return (
      <div className="mb-6 rounded-2xl bg-gradient-to-r from-amber-950/60 via-obsidian-800 to-obsidian-900 border border-amber-400/50 p-5 shadow-2xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
              Empate na Liderança!
            </div>
            <div className="font-display text-xl sm:text-2xl font-bold uppercase text-white">
              {tiedMovies.map((m) => m.shortTitle).join('  ×  ')}
            </div>
          </div>

          {me?.isHost ? (
            <button
              type="button"
              onClick={() => void tiebreakVoting({ mode: 'random' })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-obsidian-950 font-bold text-xs uppercase tracking-wider transition cursor-pointer"
            >
              <Shuffle className="w-4 h-4" />
              Sortear Desempate
            </button>
          ) : (
            <span className="text-xs text-slate-300">Aguardando o Host desempatar...</span>
          )}
        </div>

        {me?.isHost && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
            <span className="text-xs text-slate-400">Ou escolha o vencedor manualmente:</span>
            {tiedMovies.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => void tiebreakVoting({ mode: 'manual', movieId: m.id })}
                className="px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-emerald-500 hover:text-obsidian-950 border border-emerald-500/40 text-emerald-300 text-xs font-bold transition cursor-pointer"
              >
                Escolher {m.shortTitle}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mb-6 rounded-2xl glass-panel border border-slate-700 p-4 text-xs text-slate-300">
      Rodada encerrada sem votos ativos registrados.
    </div>
  );
}
