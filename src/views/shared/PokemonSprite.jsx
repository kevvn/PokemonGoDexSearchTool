import React, { useState } from 'react';
import { FALLBACK_SPRITE } from '../../models/spriteUrls';

/**
 * Offline-resilient sprite renderer with CORS-safe image loading and multi-step fallback state.
 */
function PokemonSprite({
  src,
  fallbackSrc = '',
  alt,
  className = '',
  width,
  height,
  loading = 'lazy',
}) {
  const safeSrc = typeof src === 'string' ? src : '';
  const safeFallback = typeof fallbackSrc === 'string' ? fallbackSrc : '';
  const [fallbackState, setFallbackState] = useState({ forSrc: safeSrc, step: 0 });
  const activeStep = fallbackState.forSrc === safeSrc ? fallbackState.step : 0;

  let resolvedSrc = safeSrc || FALLBACK_SPRITE;
  if (activeStep === 1 && safeFallback && safeFallback !== safeSrc) {
    resolvedSrc = safeFallback;
  } else if (activeStep >= 2 || (activeStep === 1 && (!safeFallback || safeFallback === safeSrc))) {
    resolvedSrc = FALLBACK_SPRITE;
  }

  const handleError = () => {
    if (resolvedSrc === FALLBACK_SPRITE) return;
    setFallbackState({
      forSrc: safeSrc,
      step: activeStep === 0 && safeFallback && safeFallback !== safeSrc ? 1 : 2,
    });
  };

  return (
    <img
      src={resolvedSrc}
      crossOrigin={resolvedSrc.startsWith('data:') ? undefined : 'anonymous'}
      alt={alt}
      onError={handleError}
      className={className}
      width={width}
      height={height}
      loading={loading}
    />
  );
}

export default React.memo(PokemonSprite);
