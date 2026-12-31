/** Parts that a live product will need and that nobody can rely on yet. The web app has the same switch. */
export const unfinished = (): boolean => process.env.CLIAAS_UNFINISHED === '1';
