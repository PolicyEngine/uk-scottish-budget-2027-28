# The app-v2 briefing

`render_post.py` writes the Scottish Budget 2027-28 briefing into a policyengine-app-v2 checkout from the dashboard's published results. The render stops on a figure typed in `prose.md`, so each of ours comes from the results. It runs in the project's environment, as `scottish-budget reconcile` does: the post applies G3's own rule for which gaps need a reason.

- `template.md`: the article. `{{name:...}}` is a figure, `{{block:...}}` a table, chart or list, `{{prose:slot|hint}}` a written sentence (`{{prose?:...}}` an optional one), and `<!-- if:part -->` a section left out when the results have nothing for it.
- `prose.md`: the written sentences, one per heading. They use figure tokens. A typed figure (an amount, a share, a count, the word "million") stops the render, and so does a note to self such as "TBC" or "£XXm". A figure a document states, such as a rate the Budget sets, goes in `{{given:£40 a week}}` beside its source: the render prints each one to check.
- `meta.json`: the `posts.json` entry (delete `unfilled` once the authors, cover, tags and time are settled), and:
  - `leave_out`: the sections the post leaves out, because the dashboard does too or a companion post covers them. `--with poverty` shows one again, for one render; `--councils` is `--with councils`.
  - `companions`: the posts that go with this one. Set `live` to true once one is published: the post then links it after the first measure it is about, or above the measures if it is about none of them. With `--final --app-v2`, a live one has to be in the checkout, with no marker.

## Before the day

```bash
uv run python post/render_post.py --placeholder --app-v2 ../policyengine-app-v2
```

Every figure is a `[[FILL: ...]]` marker, and none is read from the results file. An article that is not ready to publish (a marker left, or results that are not final) is written only into a checkout that has app-v2's `post-placeholders.test.ts`, which refuses markers. PolicyEngine/policyengine-app-v2#1638 adds it.

## On the day

1. After the final `combine`, `results.json` must be the file `receipt.json` describes, and the costings file the one whose path and SHA-256 the receipt records: the reasons for the gaps come from it. A placeholder file, another file than the receipt's, or a run on another forecast is refused.
2. Render, and read what it prints: the caveats of the published measures, and the parts left out.

   ```bash
   uv run python post/render_post.py --app-v2 ../policyengine-app-v2
   ```

3. Write the sentences in `prose.md` and render again, and check each `{{given:...}}` the render prints against its source. Rendering keeps the sentences, so a correction (G5) needs only another render.
4. `--councils` adds the council section, once the council check is signed off; `--with` adds any other left out.
5. `--final` writes nothing unless the results are final and app-v2's own rules pass: no marker in any form it refuses, no chart row or table cell left blank, no `unfilled` note in the entry, and the cover image in the checkout. Merge the app-v2 pull request only once `--final --app-v2` exits 0 on its head and leaves the checkout unchanged: app-v2's branch rules do not require the test that refuses markers. Without `--final`, the render prints what is not ready.

A measure we model that has no figures yet (awaiting sign-off) is a marker in the first table, not a row of "Measures we don't model". An article from results that are not final says so in a marker at its top.

Figures round as the dashboard's do (Math.round for pounds and millions, toFixed for shares and the Gini), and a test runs the dashboard's own formatters against the post's.

A withheld figure reads "withheld". A chart has no bar for it and its row's label says so. A written sentence that uses one stops the render.

A gap's reason is the costings file's for that measure and year. A year whose gap is over 10% and has no reason and cause is a marker, whatever the other years say and whatever `gap.ID` in `prose.md` says.

Each costing's `basis` must start with `static`, `behavioural` or `post-behavioural`: it says which of the Commission's rows the figure goes in. Any other stops the render. The total of the Commission's costings appears only where every one is static.

The outlook is included only if its forecast fingerprint is the receipt's and its engine pair and dataset are the results'. Otherwise the render says what differs and leaves the section out.

Council areas show each measure, and the sum of the measures' own effects under that name: no run covers the measures together by council.

The package's own cost and deciles are used once the results have them: decile cells as `decile_impact` rows of `package`, and the cost from the table `PACKAGE_COST_TABLE` names. Until then each measure stands alone.

The article also has to pass app-v2's `post-placeholders.test.ts` and `blog-chart-posts.test.ts`.
