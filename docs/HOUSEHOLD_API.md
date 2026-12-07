# The household calculator's service

The household calculator's service gives one household's net income before and after the Budget's measures, for the dashboard's household form. It is built and deployed as the UK Autumn Budget 2026 dashboard's household API (`PolicyEngine/uk-autumn-budget-dashboard-2026`: `src/uk_budget_data/api.py`, `cloudbuild.yaml`, `.github/workflows/deploy-api.yml`), adapted to this repository.

## One source for the measures

The calculator has no list of measures of its own. It applies the registry's (`src/scottish_budget/reforms.py`, with the modifiers in `measures/` and the forecast overlay in `forecast/`), chosen by the rule the example households in `results.json` follow:

- `calculator.calculator_measures("published")` takes the measures the final package run covers (`pipeline.package_measures`: computable and `placeholder=False`; `publish=True` as well only while the sign-off switch in `sign_off.py` is on, and it is off) that the registry shows in the calculator (`calculator=True`) and that no data limit blocks. These are the measures `combine` scores and `pipeline.household_rows` applies to the examples.
- Each household is computed by the examples' own code: `household.calculate_together` (policyengine-uk household simulations on the forecast overlay, with benefit cap mitigation paid in full: `household.household_scenario`), `household.figures` (the five figures), and the arithmetic of `calculator.py` and `sweep.py` (what makes up net income, each measure's part, the earnings sweep).

So editing a measure in the registry changes the published figures, the example households and the calculator together, with no second edit. `tests/test_calculator_engine.py` checks that a household's result moves when a registry measure changes, and that the calculator gives an example household the result `household_rows` gives it (figures, taxes and benefits, each measure's part and the sweep): the pensioner, a single earner, the lone parent and the two landlords. The form describes every example.

Two measures are applied since 3 December 2026: `scottish_property_income_rates`, from 2027-28, and `council_tax_energy_credit`, the £100 Household Energy Payment for homes in Bands A to D and for those in Bands E to H that get Council Tax Reduction, in 2026-27. Every computable measure (`placeholder=False`, no blocking data limit) is applied once main is redeployed, with no `publish=True` step: a merge to main that sets `placeholder=False` changes the calculator's answers when `deploy-api.yml` redeploys it.

Modes (`CALCULATOR_MEASURES`): `published` (the default, and the only one the deploy sets), `provisional` (every computable measure, as `combine --provisional`, for G2 and drills on a local build) and `placeholder` (every measure the registry can run, placeholders included, for a local preview; answers say `placeholder: true`). Never deploy the last two.

## The contract

`POST /api/household-impact`, JSON in and out (`calculator.HouseholdImpactRequest`, `calculator.household_impact`):

```json
{
  "year": 2027,
  "household": {
    "age": 40, "employment_income": 35000, "local_authority": "FIFE",
    "has_partner": false, "partner_age": 40, "partner_employment_income": 0,
    "children": [{"age": 4}, {"age": 17, "in_education": true}],
    "tenure": "RENT_PRIVATELY", "monthly_rent": 650, "council_tax_band": "D",
    "claims_universal_credit": true, "claims_council_tax_reduction": true,
    "is_carer": false, "care_hours_per_week": 35,
    "savings_interest_income": 0, "dividend_income": 0, "property_income": 0,
    "self_employment_income": 0, "state_pension": 0, "private_pension_income": 0,
    "student_loan_plan": "NONE", "energy_spending": 0, "fuel_spending": 0,
    "council_tax": 1500
  },
  "include": ["by_measure"],
  "measures": ["scottish_property_income_rates", "council_tax_energy_credit"]
}
```

`year` is a policy year, from 2026 (2026-27, the year the £100 payment is paid in) to 2031 (2031-32), and 2027 (2027-28, the Budget year) when left out. The measures applied are the same in every year: one not in force in the year asked changes nothing in it, so the page's list of measures and the service's are one list. Every field has a default; unknown fields are refused. The answer, with no `include`, has:

- `figures`: the five keys of a `households[]` row in `results.json`;
- `programmes`: what makes up net income under current law and with the measures, `{id, label, group, kind, baseline, reform, change, children}`, £ a year, the amounts positive. `group` is `income` (market income), `tax`, `benefit` or `pension` (pension contributions), and `kind` repeats it. Income Tax and Universal Credit have their parts as `children` (`{id, label, baseline, reform, change}`; Universal Credit's are before the earnings taper, and they need not add up). On each side income and benefits, less taxes and pension contributions, are net income to the penny; `other_income`, `other_taxes` and `other_benefits` rows take what the others leave out, and there is none where nothing is left. The £100 Household Energy Payment is a row of its own, `household_energy_payment`. A row the household has none of on either side is left out;
- `sweep`: net income and marginal tax rates as the first adult's employment income varies and nothing else does (below);
- `measures` (id and name of each measure applied), `council_tax`, `placeholder`, `mode`, `engine` (policyengine, policyengine-uk and policyengine-core versions) and `git_sha`.

With `include: ["by_measure"]` it also has `by_measure` (each measure alone against current law: its `change`, and as `programmes` the rows it moves by a penny or more, `{id, label, group, change}`) and `interaction` (the change less their sum). `council_tax` is the 2026-27 bill the household started from (`bill`), its `basis` (`entered`, `council` or `scotland`), the `single_person_discount` taken off an estimate (0.25 for one adult, else 0) and whether an estimate found the home `exempt` (see below).

`sweep` is the Autumn Budget's (`sweep.py`): `points` at 61 equal steps of the first adult's employment income, from £0 to £150,000 or to twice their earnings if that is more; `marginal_rates` between neighbouring points (one less the change in net income over the change in earnings); `own_point`, the household's own earnings and net income with its marginal rate over the next £200; `net_income_parts`, net income at each point split into its parts in £ with taxes negative, adding up to it; and `marginal_rate_parts`, each rate split the same way. The parts are named in `parts`, with the Scottish Child Payment and Council Tax Reduction as parts of their own.

- 422: an answer out of range or of the wrong type, naming the field (`detail[].loc`) and what is wrong (`detail[].msg`), never the value sent.
- 413: a request body over 64 KiB.
- 409: the request's `measures` are not exactly the ones this build applies. A page sends the measures its `results.json` gives figures, so a page and a service built from different registries never show a mixed answer.
- 504: the request, its wait for a free slot included, took longer than `HOUSEHOLD_CALCULATION_TIMEOUT` (240 s); a request still waiting for a slot is answered at the limit. Its runs that have not started are dropped, unless another request waits for them; a run already started finishes in its worker, and its answer is kept for the next identical request.
- Answers are checked strictly: `"yes"` is not true and `"40"` is not 40; a whole number is an amount. `measures` takes at most 64 ids of at most 64 characters, and `include` names each part once.
- `GET /api/version`: the commit, engine, mode, years, the forecast's fingerprint and each applied measure with the fingerprint of its definition (`fingerprint.measure_fingerprint`). `GET /api/health`.

### Council tax

policyengine-uk does not calculate council tax: each survey household carries its bill (before Council Tax Reduction), and the engine grows it each year to the year modelled by Scotland's council tax receipts growth net of household growth (`uprate_council_tax`). A freeze or a cap changes that growth (`measures/council_tax_freeze.py`). So the calculator asks for the household's bill for 2026-27, the one it knows, and grows it to 2027-28 by the same rule, read from each side's own parameters (`household.council_tax_growth`): under current law with the forecast, under a freeze flat in cash, under a cap at the capped rate. Asking for the 2027-28 bill instead would give both sides the same number, and a freeze would show as nothing.

`council_tax_reduction_awarded` (default false) says the household's council has awarded it Council Tax Reduction for the home: with it the household is paid the £100 in Bands E to H, whatever its answers would entitle it to (the engine leaves out the reduction for lower incomes there). `council_tax_reduction_award` (optional, £ a year, above 0, needs `council_tax_reduction_awarded`) is the award from its bill: the household's reduction (the benefit unit's `council_tax_benefit`, so the household's `council_tax_reduction` too) in place of what its answers entitle it to. Awarded with no amount, the reduction is a penny (`calculator.AWARD_WITHOUT_AMOUNT`), so the £100 follows while net income leaves the reduction out; the page says so. An award with `claims_council_tax_reduction` false, or an amount without the award, is refused.

`council_tax` is the bill as charged (after any single person discount), before Council Tax Reduction, which policyengine-uk works out from it, and without water and sewerage charges. The reduction is claimed if the answers entitle the household to it, as Universal Credit is, unless `claims_council_tax_reduction` is false: then there is none (`would_claim_council_tax_reduction`), nor the £100 in Bands E to H, which goes with it. The page sends it as false on a No, and on a Yes sends the award instead (above); "About this result" says what the award is, or that it is left out of the figures. Left out, it is estimated from the council's own Band D for 2026-27 (policyengine-uk's table, without water and sewerage), or from Scotland's average Band D for 2026-27 without a council, times the band's statutory ratio, less the 25% single person discount where one adult lives there (`calculator.council_tax_estimate`; policyengine-uk holds the discount but does not take it off). A home where nobody counts as a resident is estimated to pay nothing: with the form's questions that is a home where everyone is under 18, or under 18 or a student (an 18- or 19-year-old at school or college), which is exempt (Council Tax (Exempt Dwellings) (Scotland) Order 1997, Sch. 1 paras 10 and 18). The example households in `results.json` pay council tax the same way, from Scotland's average Band D, their band and their adults, so the calculator gives an example household its figures when no council or bill is given.

### Rental area

A private renter's Universal Credit housing element is capped at the Local Housing Allowance of their Broad Rental Market Area (BRMA). The council sets it (`calculator.COUNCIL_BRMA`, from the Scottish Government's BRMA boundaries; Argyll and Bute and East Renfrewshire straddle two BRMAs and take the one most of their people live in). Without a council the household keeps policyengine-uk's default for Scotland, Lothian, which has the most private renters and among the highest rates, so a private renter elsewhere whose rent is above their own area's rate gets more Universal Credit than they would. The population runs are unaffected: each survey household carries its own BRMA.

A household is built from the answers alone (`calculator.household_situation`): no survey data, no dataset download and no Hugging Face token. `tests/test_calculator_engine.py` checks that a request succeeds with the network cut off, this repository's dataset loaders, Hugging Face's download functions and policyengine-uk's `Microsimulation` made to fail, and every `Simulation` built from a situation. It does not patch policyengine.py's own readers: what keeps the calculator off survey data is that it builds every simulation from the answers.

## Running it locally

```
uv sync --locked --extra dev --extra model --extra api
HOUSEHOLD_WORKERS=4 PORT=8010 uv run --extra model --extra api scottish-budget-api
```

The page's household form reads the service's address from `NEXT_PUBLIC_HOUSEHOLD_API_URL`, here `http://localhost:8010/api/household-impact`. Add `CALCULATOR_MEASURES=placeholder` to answer with the placeholder measures before the day. The service loads the model in each worker before it answers (about 15 s on four workers); `HOUSEHOLD_WARM=0` skips that.

## The page

The household view's form calls the service (`dashboard/src/components/household/`: `householdApi.js` holds everything that knows the contract, `useHouseholdImpact.js` makes the two requests, `YourHouseholdResult.jsx` shows the answer). It asks for the headline (with what makes up net income and the sweep across earnings), then each measure's part. It checks every answer against `results.json`: on a model file the calculator must apply exactly the measures the file gives figures and no placeholder, every answer must come from the published figures' engine (`meta.policyengine_uk`, `meta.policyengine_core`), and every answer must name the basis of the comparison with England that the page describes (`rest_of_uk_basis`, `household.RUK_BASIS`, now `england_rules_own_council_tax`: the household under England's rules, given its own council tax and Council Tax Reduction); otherwise it says the calculator is being updated. So an older service's figures (a deploy under way, a rollback) are never shown under words that describe other figures. The policyengine.py version is not compared: it certifies the population data, which the calculator does not use, so a page whose figures moved to a new data bundle on the same engine (a preview of the branch, or the page in the minutes before the service redeploys) takes the service's answers. On the pre-release page it shows current law and "Placeholder" for the rest; an answer made with placeholder measures (a local preview) says so. While a cold service starts it says so and asks again (at most three times, within 150 s). The council tax step asks for this year's bill, optional: left empty, the service estimates it, and the result says which bill it started from, or that the home is exempt. A part that an older service or file does not have says it is not available.

Build or run the page with `NEXT_PUBLIC_HOUSEHOLD_API_URL` set, for example `NEXT_PUBLIC_HOUSEHOLD_API_URL=http://localhost:8010/api/household-impact bun run dev --port 3063` in `dashboard/`. Without it the form is a disabled preview. A Vercel production build fails without it (`dashboard/scripts/household-api-env.mjs`, run by `bun run build`), unless `HOUSEHOLD_CALCULATOR=off` says the page ships with the preview on purpose; the build refuses `off` together with an address. To take the form down, unset `NEXT_PUBLIC_HOUSEHOLD_API_URL`, set `HOUSEHOLD_CALCULATOR=off` and redeploy the page. A production build also refuses an address on the building computer (`localhost`) or one carrying a user name or password.

## Deployment

As the Autumn Budget's: a Docker image on Cloud Run, service `scottish-budget-api-2027`, project `policyengine-apps`, region `europe-west1`, image in Artifact Registry (`cloud-run-source-deploy/scottish-budget-api-2027`).

- `.github/workflows/deploy-api.yml` ("Deploy the household API") authenticates to Google Cloud through Workload Identity Federation (no stored key), archives a commit on main and submits `cloudbuild.yaml` to Cloud Build. It runs on a push to main that changes the calculator's code or image (`src/scottish_budget/**`, `pyproject.toml`, `uv.lock`, `Dockerfile`, `cloudbuild.yaml`, `.dockerignore`, `.gcloudignore`, and the dashboard's shared JSON the image copies, `dashboard/src/lib/*.json`: the disclosure floors and the council list) once the repository variable `API_DEPLOY_ON_PUSH` is `true`, and by hand (Actions, "Run workflow", deploy or rollback) at any time.
- `cloudbuild.yaml` deploys only a commit on main, checks the uploaded source is byte for byte that public commit, builds the image (`Dockerfile`: `uv sync --locked --extra model --extra api`, `CALCULATOR_MEASURES=published`), deploys it by digest as a revision with no traffic under its own tag, smoke-tests that tag with main's `deploy_smoke.py` (the commit, the mode, each measure's fingerprint as the image computes it, figures that add up, refusals), and moves traffic only if it has not changed since the build began. One deploy or rollback runs at a time. A build that fails, or does not promote, takes its tag away; a build that is cancelled or runs out of time cannot, and its tag is removed by hand (`docs/RUNBOOK.md`).
- `cloudbuild-rollback.yaml` (the workflow's rollback action) sends all traffic back to a named revision that a successful deploy built from a commit on main, after the same smoke test, and takes its own tag away the same way.
- The workflow's last step checks the live `/api/version` reports the commit, and prints the page's `NEXT_PUBLIC_HOUSEHOLD_API_URL`.

How a measure change reaches the calculator: merge the change to main; the workflow builds and deploys that commit (by itself once `API_DEPLOY_ON_PUSH` is `true`, otherwise run it by hand). Vercel rebuilds the page from the same merge. Until the new revision takes traffic (a build takes about 10 minutes), a request naming a new measure gets the 409; a measure whose values changed under the same id is not detected in that window, so check `/api/version` (each measure's fingerprint) after a correction (G5). A change to the twin under England's rules changes `household.RUK_BASIS`, which `/api/version` and every answer report: until the new revision takes traffic, the page reads the old one's answers as being updated.

### Accounts and settings

No secret is stored in the repository or the service. One-time set-up, by someone with rights on the `policyengine-apps` project and this repository's settings:

| What | Where | Value |
|---|---|---|
| Deploy environment | GitHub environment `household-api` (Settings, Environments) | deployment branches: `main` only. Both workflow jobs run in it, so the main-only rule sits where a branch's copy of the workflow cannot remove it |
| Workload Identity provider | repository variable `GCP_WORKLOAD_IDENTITY_PROVIDER` | a provider whose attribute condition trusts only this repository's `household-api` environment, run from main: `assertion.repository == 'PolicyEngine/uk-scottish-budget-2027-28' && assertion.environment == 'household-api' && assertion.ref == 'refs/heads/main'`. The last part refuses a branch's token even before the environment's branch rule is set (GitHub creates an environment a workflow names, with no rule, on its first use). Not another repository's provider widened to this one |
| Deploy service account | repository variable `GCP_DEPLOY_SERVICE_ACCOUNT` | an account that may submit Cloud Build builds and read the service in `policyengine-apps` (Cloud Build's own account deploys and moves traffic, as for `uk-budget-api-2026`) |
| Deploys on push | repository variable `API_DEPLOY_ON_PUSH` | `true` to deploy each merge that changes the calculator; unset to deploy by hand only |
| Warm instances | repository variable `API_MIN_INSTANCES` | a number from 0 to 9, `0` when unset: how many instances stay warm, each an always-on 8 vCPU / 8 GiB instance. `6` for Budget day (24 requests at once on warm instances); back to `0` after the event. The workflow passes it to the service as its minimum only on a deploy, so run "Deploy the household API" after each change |
| The page's address for it | Vercel project, Production and Preview environment variable `NEXT_PUBLIC_HOUSEHOLD_API_URL` | the service URL followed by `/api/household-impact` |

The first deploy creates the service, whose first revision takes traffic at once (Cloud Run cannot create a service without), so it is submitted by hand with `_ALLOW_CREATE=true` (from a checkout of main, after the commit is on main). If that revision fails to start, or fails the build's checks or its smoke test, the build deletes the service it created (only a service carrying the build's id), so nothing broken stays live; submit it again once fixed.

```
git archive <commit> | tar -x -C <empty dir>
gcloud builds submit <dir> --project policyengine-apps --region europe-west1 \
  --config cloudbuild.yaml --substitutions _GIT_SHA=<commit>,_ALLOW_CREATE=true
```

### Size and cost

Each answer is two household simulations (current law with the household across earnings; the measures with the same and its twin under England's rules), and the split by measure one more per measure. A simulation takes several seconds of one CPU, nearly all of it to build: the copies of the household it holds add little, so everything that shares a policy side is in one. An instance has 8 vCPU, 8 GiB and eight worker processes (`_CPU`, `_MEMORY`, `_WORKERS` in `cloudbuild.yaml`), at most 10 instances (`_MAX_INSTANCES`, set for the service and for each revision, so a tagged candidate with no traffic is capped too), each sent at most 4 requests at once (`_CONCURRENCY`: Cloud Run's `--concurrency` and the service's own `HOUSEHOLD_CONCURRENT_REQUESTS`, kept equal so a burst starts new instances rather than waiting in busy ones), and scales to zero when `API_MIN_INSTANCES` is 0: then a visitor after a quiet spell waits for a cold start (about 30 s).

## What it does not do yet

- Where the household sits among people in Scotland: the service reads no survey data. The page places a household on `income_distribution` in `results.json`, when the file has it.
- The extra Council Tax Reduction relief for lower incomes in Bands E to H (from the 2017 rise in those bands' ratios): policyengine-uk does not have it. A household that would get that relief alone is shown no reduction, so no £100 in Bands E to H either; the form and the result say so.
- Council tax discounts and exemptions other than the single person discount and the exemption for a home of under-18s and students: for example a home whose residents are all disregarded for other reasons, which gets 50% off (s.79(2)(b)). Disregarded residents other than young people in full-time education.
