/**
 * The canonical Doodle Live hero character, chosen in the 2026-12-15 live
 * tuning round (docs/live-test/tuned/tuned-hero-1-smirk.svg): a hooded yellow
 * raincoat cat with rounded rabbit-like ears with pink insides, a gray round
 * face, half-lidded sideways eyes and a one-sided sneering smirk, two round
 * buttons on a center seam, gray feet, a gray curled tail on the right and a
 * small arm nub on the left.
 *
 * It follows the contract in prompts/system.md: 512x512 viewBox, one element
 * per line, only path/circle/g, the five groups in order, head first.
 * A test asserts this string is byte-identical to src/examples/hero-cat.svg.
 */
export const HERO_CAT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<g id="head">
<path d="M256 92 C176 92 128 152 126 224 C124 300 180 336 256 336 C332 336 388 300 386 224 C384 152 336 92 256 92 Z" fill="#f2c14e" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M168 108 C160 84 158 62 172 56 C188 50 204 72 208 92" fill="#f2c14e" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M344 108 C352 84 354 62 340 56 C324 50 308 72 304 92" fill="#f2c14e" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M180 112 C174 92 172 74 180 70 C190 66 200 84 202 98" fill="#e58a8a" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M332 112 C338 92 340 74 332 70 C322 66 312 84 310 98" fill="#e58a8a" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M256 120 C196 120 158 168 156 228 C154 288 200 316 256 316 C312 316 358 288 356 228 C354 168 316 120 256 120 Z" fill="#9aa0aa" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M150 210 C140 176 142 140 164 128 C186 116 208 132 214 150" fill="none" stroke="#e0a92e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M362 210 C372 176 370 140 348 128 C326 116 304 132 298 150" fill="none" stroke="#e0a92e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M226 150 C238 142 274 142 286 150" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M248 232 L264 232 L256 244 Z" fill="#e58a8a" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</g>
<g id="body">
<path d="M256 312 C196 312 158 348 156 396 C154 440 196 462 256 462 C316 462 358 440 356 396 C354 348 316 312 256 312 Z" fill="#f2c14e" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M256 318 L256 458" fill="none" stroke="#e0a92e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M226 340 C220 380 220 420 226 452" fill="none" stroke="#e0a92e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M286 340 C292 380 292 420 286 452" fill="none" stroke="#e0a92e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="256" cy="356" r="7" fill="#e0a92e" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="256" cy="398" r="7" fill="#e0a92e" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</g>
<g id="eyes">
<path d="M196 200 C208 194 226 194 236 200" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M276 196 C288 188 304 188 316 194" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M202 214 C212 210 224 210 232 214" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M280 214 C288 210 300 210 310 214" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="222" cy="212" r="6" fill="#2b2b2b"/>
<circle cx="302" cy="212" r="6" fill="#2b2b2b"/>
</g>
<g id="mouth">
<path d="M228 270 C244 262 268 264 284 256" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M240 280 C250 276 262 274 272 276" fill="none" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</g>
<g id="limbs">
<path d="M196 448 C190 468 196 486 210 486 C224 486 228 470 226 452" fill="#9aa0aa" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M316 448 C322 468 316 486 302 486 C288 486 284 470 286 452" fill="#9aa0aa" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M356 400 C390 404 404 428 396 448 C390 462 376 460 372 448" fill="#9aa0aa" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M158 372 C142 380 140 396 150 402" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
</g>
</svg>`;

export default HERO_CAT_SVG;
