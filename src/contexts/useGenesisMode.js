import { useContext } from 'react';
import { GenesisModeContext } from './GenesisModeState';

export function useGenesisMode() {
  const context = useContext(GenesisModeContext);

  if (!context) {
    throw new Error('useGenesisMode debe utilizarse dentro de GenesisModeProvider');
  }

  return context;
}
