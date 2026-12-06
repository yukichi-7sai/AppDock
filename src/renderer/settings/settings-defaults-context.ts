import { createContext, useContext } from 'react';
import { createDefaultSettings } from '../../shared/settings-schema';

export const SettingsDefaultsContext = createContext(createDefaultSettings());
export const useSettingsDefaults = () => useContext(SettingsDefaultsContext);
