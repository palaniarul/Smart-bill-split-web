import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { installInMemoryWebLocks } from './helpers/inMemoryWebLocks';

// Provide Web Locks in jsdom strictly for tests; production code fails closed when absent.
installInMemoryWebLocks();
