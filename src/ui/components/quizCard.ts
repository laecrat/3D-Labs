import type { VivaQuestion } from '../../types/practical';
import { escapeHtml } from '../../core/validation';

export interface QuizCardOptions {
  question: VivaQuestion;
  index: number;
  initiallyAnswered?: boolean;
  onAnswer: (questionId: string, correct: boolean) => void;
}

const TYPE_LABEL: Record<VivaQuestion['type'], string> = {
  recall: 'Recall',
  conceptual: 'Conceptual',
  'instrument-error': 'Instrument / Error',
  application: 'Application',
};

export function createQuizCard(options: QuizCardOptions): HTMLElement {
  const { question, index, onAnswer } = options;
  const card = document.createElement('article');
  card.className = 'card';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.justifyContent = 'space-between';
  header.style.alignItems = 'center';
  header.style.gap = '10px';
  header.style.marginBottom = '8px';
  header.innerHTML = `
    <span class="mono" style="font-size:0.78rem;color:var(--text-soft);">Q${index + 1}</span>
    <span class="badge badge-not-started">${escapeHtml(TYPE_LABEL[question.type])}</span>
  `;
  card.append(header);

  const prompt = document.createElement('p');
  prompt.style.margin = '0 0 10px';
  prompt.style.fontWeight = '600';
  prompt.textContent = question.question;
  card.append(prompt);

  const feedback = document.createElement('div');
  feedback.className = 'callout';
  feedback.style.display = 'none';
  feedback.style.marginTop = '10px';

  const showAnswer = (isCorrect?: boolean) => {
    feedback.style.display = 'block';
    feedback.className =
      isCorrect === undefined
        ? 'callout'
        : isCorrect
          ? 'callout callout-success'
          : 'callout callout-danger';
    const prefix =
      isCorrect === undefined
        ? 'Examiner answer: '
        : isCorrect
          ? 'Correct! '
          : 'Not quite. Examiner answer: ';
    feedback.innerHTML = `<strong>${prefix}</strong>${escapeHtml(question.answer)}`;
  };

  if (question.options && question.correctIndex !== undefined) {
    const optsWrap = document.createElement('div');
    optsWrap.className = 'quiz-options';
    let locked = false;

    const buttons: HTMLButtonElement[] = [];
    question.options.forEach((opt, optIdx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-option';
      btn.textContent = opt;
      btn.addEventListener('click', () => {
        if (locked) return;
        locked = true;
        const isCorrect = optIdx === question.correctIndex;
        buttons.forEach((b, i) => {
          b.disabled = true;
          if (i === question.correctIndex) b.classList.add('correct');
          else if (i === optIdx && !isCorrect) b.classList.add('incorrect');
        });
        showAnswer(isCorrect);
        onAnswer(question.id, isCorrect);
      });
      buttons.push(btn);
      optsWrap.append(btn);
    });
    card.append(optsWrap);
  } else {
    const revealBtn = document.createElement('button');
    revealBtn.type = 'button';
    revealBtn.className = 'btn btn-sm';
    revealBtn.textContent = 'Show examiner answer';
    revealBtn.addEventListener('click', () => {
      revealBtn.disabled = true;
      showAnswer(undefined);
      onAnswer(question.id, true);
    });
    card.append(revealBtn);
  }

  if (options.initiallyAnswered) {
    const hint = document.createElement('span');
    hint.style.display = 'inline-block';
    hint.style.marginTop = '8px';
    hint.style.fontSize = '0.78rem';
    hint.style.color = 'var(--success)';
    hint.textContent = '✓ Previously practiced';
    card.append(hint);
  }

  card.append(feedback);
  return card;
}
