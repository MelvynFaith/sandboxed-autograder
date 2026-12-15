import { configure } from '@testing-library/react'

// Every page behind the sign-in loads on first visit (lazy routes), so a findBy* may wait for a module
// transform on a busy CI runner. The default of 1 s is too tight for that; a test that is right still
// finishes as soon as the element appears, so this only changes how long a wrong one waits.
configure({ asyncUtilTimeout: 5000 })
