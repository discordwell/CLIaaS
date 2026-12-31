/** Parts that a live product will need and that nobody can rely on yet. Off for everybody who does not ask for them. */
export const unfinished = (): boolean => process.env.CLIAAS_UNFINISHED === '1';
