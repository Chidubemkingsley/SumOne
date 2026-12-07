/**
 * Browser shim for Node's `fs`.
 *
 * `@anchor-lang/core`'s browser bundle contains a dead Node-only branch that
 * calls `require("fs")` for ANCHOR_WALLET. The branch is never taken in the
 * browser, but Turbopack still has to resolve the import. Anchoring it to this
 * empty module keeps the client bundle buildable without shipping Node APIs.
 */
const empty = {};
export default empty;
export const readFileSync = undefined;
export const existsSync = () => false;
