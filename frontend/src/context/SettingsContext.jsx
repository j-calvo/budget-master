import React, { createContext, useState, useEffect, useContext } from 'react';
import api from '../api';
import i18n from '../i18n';
import { syncThemeColorMeta } from '../lib/themeColor';

const SettingsContext = createContext();

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState({
    defaultCurrency: 'USD',
    language: 'en-US',
    fontFamily: 'Outfit',
    theme: 'light'
  });
  const [currencies, setCurrencies] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchSettings = async () => {
    try {
      const [settRes, currRes] = await Promise.all([
        api.get('/settings'),
        api.get('/currencies')
      ]);
      setSettings(settRes.data);
      setCurrencies(currRes.data);
      if (settRes.data.language) i18n.changeLanguage(settRes.data.language);
    } catch (err) {
      console.error('Failed to load settings', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (settings.fontFamily) {
      document.body.style.fontFamily = `'${settings.fontFamily}', sans-serif`;
    }
  }, [settings.fontFamily]);

  useEffect(() => {
    const activeTheme = settings.theme || 'emerald';
    document.documentElement.setAttribute('data-theme', activeTheme);
    syncThemeColorMeta(activeTheme);
  }, [settings.theme]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      fetchSettings();
    } else {
      setIsLoading(false);
    }
  }, []);

  const updateSettings = async (newSettings) => {
    try {
      const res = await api.put('/settings', newSettings);
      setSettings(res.data);
      if (res.data.language) i18n.changeLanguage(res.data.language);
      return true;
    } catch (err) {
      console.error('Failed to update settings', err);
      return false;
    }
  };

  return (
    <SettingsContext.Provider value={{ settings, updateSettings, currencies, isLoading }}>
      {children}
    </SettingsContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings() {
  return useContext(SettingsContext);
}
