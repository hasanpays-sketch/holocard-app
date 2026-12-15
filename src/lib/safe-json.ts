/** JSON that is safe to place inside an inline <script>. */
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
export const safeJson = (x: unknown) => JSON.stringify(x).replace(/</g, "\\u003c").split(LS).join("\\u2028").split(PS).join("\\u2029");
