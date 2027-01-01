/** What customers press, from 1 to 5, and what the team reads. */
export const RATINGS = ['bad', 'not good', 'so so', 'good', 'very good'] as const;
export const ratingWord = (rating: number | string | null | undefined): string => RATINGS[Number(rating) - 1] ?? String(rating);
/** Somebody should look at it. */
export const isUnhappy = (rating: number | string | null | undefined): boolean => Number(rating) <= 2;
