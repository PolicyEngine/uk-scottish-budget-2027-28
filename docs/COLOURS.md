# Colours

Charts take every colour from `dashboard/src/utils/chartTheme.js`. Components never write a hex value (`utils.test.js` checks it).

| Use | Token | Hex |
|---|---|---|
| Gain | primary-600 | #2C7A7B |
| Loss | gray-400 | #9CA3AF |
| Neutral | gray-500 | #6B7280 |
| Grid | border-light | #E2E8F0 |
| Policy years, first to last | primary-700, 600, 500, 400, 300 | #285E61, #2C7A7B, #319795, #38B2AC, #4FD1C5 |

A chart with fewer series than five spreads them over the same ramp: two take its ends, primary-700 and primary-300.

Selected chips and cards show by fill and border only, with no tick badges.
