export const FOLDED = "cliaas-menu";

/** Runs before the first paint, so that a folded menu does not jump. */
export const RESTORE_FOLD = `try{if(localStorage.getItem("${FOLDED}")==="folded")document.documentElement.dataset.menu="folded"}catch(e){}`;
