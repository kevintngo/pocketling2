// Print CIELAB statistics for any pictures: node tools/art/stats.mjs a.png [b.png ...]
import { loadLinear } from './lib/colour.mjs';
import { measure, formatStats } from './lib/measure.mjs';
for (const p of process.argv.slice(2)) console.log(formatStats(p, measure(await loadLinear(p, { width: 960, height: 600 }))));
