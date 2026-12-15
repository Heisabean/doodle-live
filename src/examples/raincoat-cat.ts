/**
 * Hand-written recorded example used by the replay mode in `api/draw.ts`.
 *
 * It follows the contract in `prompts/system.md`: 512x512 viewBox, one element
 * per line, only path/circle/ellipse/line/g, the five groups in order, and the
 * head outline before everything else. A grumpy grey cat in a yellow raincoat.
 */
export const RAINCOAT_CAT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<g id="head">
<path d="M256 104 C202 104 162 146 158 204 L136 136 L148 232 C150 300 196 344 256 344 C316 344 362 300 364 232 L376 136 L354 204 C350 146 310 104 256 104 Z" fill="#9aa3ad" stroke="#2b2b2b" stroke-width="6" stroke-linejoin="round"/>
<path d="M158 204 L142 148 L170 182 Z" fill="#e8a0a0" stroke="#2b2b2b" stroke-width="4" stroke-linejoin="round"/>
<path d="M354 204 L370 148 L342 182 Z" fill="#e8a0a0" stroke="#2b2b2b" stroke-width="4" stroke-linejoin="round"/>
</g>
<g id="body">
<path d="M256 78 C176 78 120 138 120 222 C120 252 128 276 142 296 L164 290 C148 268 140 246 140 222 C140 150 188 100 256 100 C324 100 372 150 372 222 C372 246 364 268 348 290 L370 296 C384 276 392 252 392 222 C392 138 336 78 256 78 Z" fill="#ffd400" stroke="#2b2b2b" stroke-width="6" stroke-linejoin="round"/>
<path d="M168 300 C150 332 148 384 154 436 L358 436 C364 384 362 332 344 300 C320 322 290 332 256 332 C222 332 192 322 168 300 Z" fill="#ffd400" stroke="#2b2b2b" stroke-width="6" stroke-linejoin="round"/>
<path d="M186 304 L256 362 L326 304" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="256" cy="388" r="8" fill="#2b2b2b"/>
<circle cx="256" cy="418" r="8" fill="#2b2b2b"/>
<path d="M356 420 C400 420 416 392 398 368 C388 354 370 354 362 366" fill="none" stroke="#2b2b2b" stroke-width="10" stroke-linecap="round"/>
</g>
<g id="eyes">
<ellipse cx="214" cy="228" rx="21" ry="23" fill="#fffdf8" stroke="#2b2b2b" stroke-width="5"/>
<ellipse cx="298" cy="228" rx="21" ry="23" fill="#fffdf8" stroke="#2b2b2b" stroke-width="5"/>
<ellipse cx="214" cy="232" rx="8" ry="11" fill="#2b2b2b"/>
<ellipse cx="298" cy="232" rx="8" ry="11" fill="#2b2b2b"/>
<path d="M188 198 L240 212" fill="none" stroke="#2b2b2b" stroke-width="9" stroke-linecap="round"/>
<path d="M324 198 L272 212" fill="none" stroke="#2b2b2b" stroke-width="9" stroke-linecap="round"/>
</g>
<g id="mouth">
<path d="M246 262 L266 262 L256 274 Z" fill="#e88a8a" stroke="#2b2b2b" stroke-width="4" stroke-linejoin="round"/>
<path d="M232 294 C244 306 268 306 280 294" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round"/>
<line x1="178" y1="258" x2="132" y2="250" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round"/>
<line x1="178" y1="272" x2="130" y2="278" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round"/>
<line x1="334" y1="258" x2="380" y2="250" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round"/>
<line x1="334" y1="272" x2="382" y2="278" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round"/>
</g>
<g id="limbs">
<ellipse cx="186" cy="452" rx="30" ry="16" fill="#9aa3ad" stroke="#2b2b2b" stroke-width="5"/>
<ellipse cx="326" cy="452" rx="30" ry="16" fill="#9aa3ad" stroke="#2b2b2b" stroke-width="5"/>
</g>
</svg>
`;

export default RAINCOAT_CAT_SVG;
