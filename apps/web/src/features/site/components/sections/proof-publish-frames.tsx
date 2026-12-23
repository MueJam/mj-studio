const tidePoster = "/assets/video/tide-poster.webp";
const cityPoster = "/assets/video/city-poster.webp";
const bloomPoster = "/assets/video/bloom-poster.webp";

export default function ProofPublishFrames() {
  return (
    <div className="frames on-dark">
      <div
        className="frames__inner"
        role="img"
        aria-label="Illustrative preview: one edit framed three ways — 16:9 for YouTube, 9:16 for Shorts and 1:1 for the feed."
      >
        <div className="frames__item frames__item--wide" aria-hidden="true">
          <div className="frames__frame frames__frame--wide">
            <img src={cityPoster} width="720" height="405" alt="" loading="lazy" decoding="async" />
          </div>
          <span className="frames__label">16:9 · YouTube</span>
        </div>
        <div className="frames__item" aria-hidden="true">
          <div className="frames__frame frames__frame--tall">
            <img src={tidePoster} width="360" height="640" alt="" loading="lazy" decoding="async" />
          </div>
          <span className="frames__label">9:16 · Shorts</span>
        </div>
        <div className="frames__item" aria-hidden="true">
          <div className="frames__frame frames__frame--square">
            <img
              src={bloomPoster}
              width="576"
              height="576"
              alt=""
              loading="lazy"
              decoding="async"
            />
          </div>
          <span className="frames__label">1:1 · Feed</span>
        </div>
      </div>
      <p className="frames__foot">1080p · MP4 · 0 watermark</p>
    </div>
  );
}
