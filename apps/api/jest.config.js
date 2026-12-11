/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testMatch: ['**/*.spec.ts'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/scheduler.ts'],
  coverageDirectory: 'coverage',
  clearMocks: true,
  // Unit tests must never require a live database or Redis (INV-S06:
  // identical results with Redis up / flushed / down).
  testPathIgnorePatterns: ['/node_modules/', '/dist/'],
};
