import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { lintTagMap, resolveTagsList } from '../models/tagModel';
import {
  SAFETY_SHIELD_DEFINITIONS,
  buildTriageFunnels,
  createDefaultSafetyShields,
  triageUiStore,
} from '../models/triageFunnelModel';

export function useTriageFunnelsController({ metaSnapshot, customTagMap, customTags }) {
  const effectiveTagMap = customTagMap ?? customTags?.tagMap ?? null;

  const uiState = useSyncExternalStore(
    triageUiStore.subscribe,
    triageUiStore.getSnapshot,
    triageUiStore.getServerSnapshot
  );

  const [safetyShields, setSafetyShields] = useState(createDefaultSafetyShields);
  const [shieldsOpen, setShieldsOpen] = useState(false);

  const setActiveMode = useCallback((mode) => {
    triageUiStore.setState((prev) => ({ ...prev, activeMode: mode }));
  }, []);

  const setAgeScope = useCallback((scope) => {
    triageUiStore.setState((prev) => ({ ...prev, ageScope: scope }));
  }, []);

  const setPveType = useCallback((typeName) => {
    triageUiStore.setState((prev) => ({ ...prev, pveType: typeName }));
  }, []);

  const toggleShield = useCallback((shieldId) => {
    setSafetyShields((prev) => ({
      ...prev,
      [shieldId]: !prev[shieldId],
    }));
  }, []);

  const resetShields = useCallback(() => {
    setSafetyShields(createDefaultSafetyShields());
  }, []);

  const toggleShieldsPanel = useCallback(() => {
    setShieldsOpen((v) => !v);
  }, []);

  const toggleEmergencyPanel = useCallback(() => {
    triageUiStore.setState((prev) => ({ ...prev, emergencyOpen: !prev.emergencyOpen }));
  }, []);

  const toggleStepDone = useCallback((stepId) => {
    if (!stepId) return;
    triageUiStore.setState((prev) => ({
      ...prev,
      completedSteps: {
        ...prev.completedSteps,
        [stepId]: !prev.completedSteps?.[stepId],
      },
    }));
  }, []);

  const markStepCopied = useCallback((stepId) => {
    if (!stepId) return;
    triageUiStore.setState((prev) => ({
      ...prev,
      lastCopiedStepId: stepId,
    }));
  }, []);

  const resetStepProgress = useCallback(() => {
    triageUiStore.setState((prev) => ({
      ...prev,
      completedSteps: {},
      lastCopiedStepId: null,
    }));
  }, []);

  const enabledShieldCount = useMemo(
    () => SAFETY_SHIELD_DEFINITIONS.filter((d) => safetyShields[d.id]).length,
    [safetyShields]
  );

  const completedStepCount = useMemo(
    () => Object.values(uiState.completedSteps || {}).filter(Boolean).length,
    [uiState.completedSteps]
  );

  const resolvedTags = useMemo(
    () => (effectiveTagMap ? resolveTagsList(effectiveTagMap) : customTags?.resolvedTags || []),
    [effectiveTagMap, customTags?.resolvedTags]
  );

  const tagErrorCount = useMemo(() => {
    if (customTags?.lintResults) return customTags.lintResults.errorCount || 0;
    return effectiveTagMap ? lintTagMap(effectiveTagMap).errorCount : 0;
  }, [effectiveTagMap, customTags?.lintResults]);

  const missingCoreLock = !safetyShields.untagged || !safetyShields.favorite;

  const funnels = useMemo(
    () =>
      buildTriageFunnels(metaSnapshot, effectiveTagMap, {
        ageScope: uiState.ageScope,
        safetyShields,
        pveType: uiState.pveType,
      }),
    [metaSnapshot, effectiveTagMap, uiState.ageScope, safetyShields, uiState.pveType]
  );

  return useMemo(
    () => ({
      activeMode: uiState.activeMode,
      setActiveMode,
      ageScope: uiState.ageScope,
      setAgeScope,
      pveType: uiState.pveType,
      setPveType,
      safetyShields,
      shieldsOpen,
      emergencyOpen: uiState.emergencyOpen,
      completedSteps: uiState.completedSteps,
      completedStepCount,
      lastCopiedStepId: uiState.lastCopiedStepId,
      enabledShieldCount,
      missingCoreLock,
      resolvedTags,
      tagErrorCount,
      funnels,
      toggleShield,
      resetShields,
      toggleShieldsPanel,
      toggleEmergencyPanel,
      toggleStepDone,
      markStepCopied,
      resetStepProgress,
    }),
    [
      uiState.activeMode,
      uiState.ageScope,
      uiState.pveType,
      uiState.emergencyOpen,
      uiState.completedSteps,
      uiState.lastCopiedStepId,
      setActiveMode,
      setAgeScope,
      setPveType,
      safetyShields,
      shieldsOpen,
      completedStepCount,
      enabledShieldCount,
      missingCoreLock,
      resolvedTags,
      tagErrorCount,
      funnels,
      toggleShield,
      resetShields,
      toggleShieldsPanel,
      toggleEmergencyPanel,
      toggleStepDone,
      markStepCopied,
      resetStepProgress,
    ]
  );
}
