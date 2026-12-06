import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { useHostTranslation } from '../HostTranslation';

const PreparationCount = createContext<Dispatch<SetStateAction<number>> | null>(null);
const Preparing = createContext(false);

export function SpacePreviewStatusProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  return (
    <PreparationCount.Provider value={setCount}>
      <Preparing.Provider value={count > 0}>{children}</Preparing.Provider>
    </PreparationCount.Provider>
  );
}

export function SpacePreviewPreparing() {
  const setCount = useContext(PreparationCount);
  useLayoutEffect(() => {
    if (!setCount) return;
    setCount((count) => count + 1);
    return () => setCount((count) => count - 1);
  }, [setCount]);
  return null;
}

export function SpacePreviewStatus() {
  const preparing = useContext(Preparing);
  const { t } = useHostTranslation();
  return (
    <>
      {preparing && ' · '}
      <span role="status">{preparing ? t('space.previewPane.preparing') : ''}</span>
    </>
  );
}
