# Frozen copies for tests

`templateResults.json` and `templateForecasts.json` are copies of the pre-release `public/data/results.json` and `public/data/sfc_forecasts.json`, as the Python tests keep a frozen template registry (`tests/template_registry.py`).

The component tests read these copies, not the public files. On the day the public files hold provisional and then final figures, and a test that expects placeholder content would fail for no real reason. Three tests still read the public files, because they must hold at every stage:

- `src/liveData.test.jsx`: every view draws the committed `results.json` with no broken figure;
- `src/utils/checkPublicFiles.test.js`: the public-data guard passes on `public/data`;
- `src/components/forecast/forecast.test.jsx`: the published forecasts file.

To refresh a copy after the template changes, copy the public file again while it is still the pre-release template (`make placeholder` writes it).
