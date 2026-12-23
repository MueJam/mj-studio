import { specRows } from "../../data/recipe-anatomy";

export default function RecipeAnatomyCard() {
  return (
    <div className="recipe-anatomy__card on-dark">
      <div className="recipe-anatomy__card-head">
        <span className="recipe-anatomy__card-kicker">Saved recipe</span>
        <span className="badge badge--on-dark">Fast Shorts</span>
      </div>
      <p className="recipe-anatomy__card-title">Punchy, but still readable.</p>
      <dl className="recipe-anatomy__spec">
        {specRows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="recipe-anatomy__card-foot">
        <span className="recipe-anatomy__swatch" aria-hidden="true"></span>
        <span>Amber accent · checked on ink</span>
      </div>
    </div>
  );
}
