import { createContext } from 'react';

/** A managed view can lay out its controls before it can receive focus or keyboard input. */
export const ManagementViewInteractive = createContext(true);
