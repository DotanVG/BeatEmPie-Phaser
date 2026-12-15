// The game currently has English UI only. Keep the agreed Hebrew copy alongside it.
export const SAVE_COPY = {
  en: {
    'card.title': 'New score!',
    'card.score': '{score} points',
    'card.skip': 'Not now',
    'card.open': 'Save score',
    'toast.retry': 'Retry',
    'toast.saving': 'Saving score',
    'bar.placeholder': 'Your nickname',
    'bar.hint': '3–16 letters or numbers',
    'bar.save': 'Save',
    'save.ok.rank': "You're #{rank}!",
    'save.notbest': 'Saved. Your best is still {best}.',
    'save.notlisted': 'Saved. Not in the top 50 yet.',
  },
  he: {
    'card.title': 'שיא חדש!',
    'card.score': '{score} נקודות',
    'card.skip': 'לא עכשיו',
    'card.open': 'שמירת ניקוד',
    'toast.retry': 'לנסות שוב',
    'toast.saving': 'שומר ניקוד',
    'bar.placeholder': 'הכינוי שלך',
    'bar.hint': '3–16 אותיות או מספרים',
    'bar.save': 'שמירה',
    'save.ok.rank': 'אתם במקום {rank}!',
    'save.notbest': 'נשמר. השיא שלך עדיין {best}.',
    'save.notlisted': 'נשמר. עוד לא בטופ 50.',
  },
} as const;

export const saveCopy = SAVE_COPY.en;
