# The app-v2 briefing

`render_post.py` writes the Scottish Budget 2027-28 briefing into a policyengine-app-v2 checkout from the dashboard's published results, so no figure is typed by hand. It needs Python only.

- `template.md`: the article. `{{name:...}}` is a figure, `{{block:...}}` a table, chart or list, `{{prose:slot|hint}}` a written sentence (`{{prose?:...}}` an optional one), and `<!-- if:part -->` a section left out when the results have nothing for it.
- `prose.md`: the written sentences, one per heading. They may use figure tokens, never typed figures.
- `meta.json`: the `posts.json` entry. Delete `unfilled` once the authors, cover, tags and time are settled.

## Before the day

```bash
uv run python post/render_post.py --placeholder --app-v2 ../policyengine-app-v2
```

Every figure is a `[[FILL: ...]]` marker, and none is read from the results file.

## On the day

1. After the final `combine`, `results.json` must be the file `receipt.json` describes. A placeholder file, another file than the receipt's, or a run on another forecast is refused.
2. Render, and read what it prints: the caveats of the published measures, and the parts left out.

   ```bash
   uv run python post/render_post.py --app-v2 ../policyengine-app-v2
   ```

3. Write the sentences in `prose.md` and render again. Rendering keeps them, so a correction (G5) needs only another render.
4. `--councils` adds the council section, once the council check is signed off.
5. `--final` writes nothing unless the results are final and no marker is left.

A withheld figure reads "withheld". A chart has no bar for it and its row's label says so. A written sentence that uses one stops the render.

The package's own cost and deciles are used once the results have them: decile cells as `decile_impact` rows of `package`, and the cost from the table `PACKAGE_COST_TABLE` names. Until then each measure stands alone.

The article also has to pass app-v2's `post-placeholders.test.ts` and `blog-chart-posts.test.ts`.
