import type { AnyPractical } from '../../types/practical';
import type { PracticalProgress } from '../../types/progress';
import { escapeHtml } from '../../core/validation';
import { updatePracticalProgress } from '../../core/storage';
import { createQuizCard } from '../components/quizCard';

export function renderVivaTab(
  practical: AnyPractical,
  progress: PracticalProgress,
  onProgressUpdate: (next: PracticalProgress) => void
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'tab-panel';

  const answeredSet = new Set(progress.viva?.answeredIds ?? []);
  const missedSet = new Set(progress.viva?.missedIds ?? []);
  let sessionCorrect = 0;
  let sessionAnswered = 0;

  const scoreBar = document.createElement('section');
  scoreBar.className = 'card';
  const renderScoreBar = () => {
    const best = progress.viva?.bestScore ?? 0;
    const total = practical.viva.length;
    scoreBar.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
        <div>
          <h2 style="margin:0;font-size:1.06rem;">Viva Voce Practice</h2>
          <div style="font-size:0.84rem;color:var(--text-muted);">${total} examiner-style questions covering recall, concepts, errors &amp; applications.</div>
        </div>
        <div class="mono" style="font-size:0.88rem;color:var(--text-muted);">
          Session: <strong>${sessionCorrect}/${sessionAnswered}</strong> · Best saved: <strong>${best}/${total}</strong>
        </div>
      </div>
    `;
  };
  renderScoreBar();
  wrap.append(scoreBar);

  const quizList = document.createElement('div');
  quizList.style.display = 'flex';
  quizList.style.flexDirection = 'column';
  quizList.style.gap = '12px';

  practical.viva.forEach((q, idx) => {
    const card = createQuizCard({
      question: q,
      index: idx,
      initiallyAnswered: answeredSet.has(q.id),
      onAnswer: (questionId, isCorrect) => {
        sessionAnswered += 1;
        if (isCorrect) {
          sessionCorrect += 1;
          missedSet.delete(questionId);
        } else {
          missedSet.add(questionId);
        }
        answeredSet.add(questionId);

        const next = updatePracticalProgress(practical.id, (cur) => {
          const prevBest = cur.viva?.bestScore ?? 0;
          return {
            ...cur,
            viva: {
              attempts: (cur.viva?.attempts ?? 0) + (sessionAnswered === 1 ? 1 : 0),
              bestScore: Math.max(prevBest, sessionCorrect),
              totalQuestions: practical.viva.length,
              answeredIds: [...answeredSet],
              missedIds: [...missedSet],
              lastAttemptAt: new Date().toISOString(),
            },
          };
        });
        progress = next;
        onProgressUpdate(next);
        renderScoreBar();
      },
    });
    quizList.append(card);
  });
  wrap.append(quizList);

  const mistakesCard = document.createElement('section');
  mistakesCard.className = 'card';
  const rows = practical.commonMistakes
    .map(
      (m) => `
      <tr>
        <td><strong>${escapeHtml(m.mistake)}</strong>${m.detectableInLab ? ' <span class="badge badge-pilot">In Lab</span>' : ''}</td>
        <td>${escapeHtml(m.effect)}</td>
        <td>${escapeHtml(m.fix)}</td>
      </tr>`
    )
    .join('');

  mistakesCard.innerHTML = `
    <h2 style="margin:0 0 12px;font-size:1.06rem;">Common Lab Mistakes &amp; How to Avoid Them</h2>
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Mistake</th><th>Effect on Reading / Result</th><th>Prevention / Recovery</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
  wrap.append(mistakesCard);

  return wrap;
}
