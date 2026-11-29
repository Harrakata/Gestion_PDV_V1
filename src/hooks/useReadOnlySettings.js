import { createContext, createElement, useContext } from 'react';
import { useOutletContext } from 'react-router-dom';

// Lecture seule d'une section de Paramètres, en plus de celle de l'onglet entier.
const SectionReadOnlyContext = createContext(false);

/** Met une section de Paramètres en lecture seule pour tout ce qu'elle contient. */
export const SettingsSectionReadOnly = ({ readOnly, children }) =>
  createElement(SectionReadOnlyContext.Provider, { value: Boolean(readOnly) }, children);

/** L'écran Paramètres (ou la section en cours) est-il ouvert en lecture seule pour ce profil ? */
export const useReadOnlySettings = () => {
  const sectionReadOnly = useContext(SectionReadOnlyContext);
  return useOutletContext()?.canWriteCurrentPage === false || sectionReadOnly;
};
