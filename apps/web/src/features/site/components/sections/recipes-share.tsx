import { Icon } from "@muejam/ui";

export default function RecipesShare() {
  return (
    <section className="recipes-share on-dark on-oxblood" aria-labelledby="recipes-share-title">
      <div className="container recipes-share__inner">
        <div data-reveal>
          <h2 id="recipes-share-title">Share the look, not the files.</h2>
          <p className="lede">
            Send a collaborator a Recipe link and their timeline opens with the same pacing,
            captions and safe zones as yours. Their footage never has to leave their machine.
          </p>
        </div>
        <div className="recipes-share__actions">
          <a className="btn btn--primary btn--lg" href="/early-access">
            Get early access
            <Icon name="arrow-right" size={19} />
          </a>
          <a className="arrow-link" href="/pricing">
            <span>See what is planned</span>
            <Icon name="arrow-right" size={18} />
          </a>
        </div>
      </div>
    </section>
  );
}
