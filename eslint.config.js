import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'dist-server/**/*', 'release/**/*', 'electron/**/*', 'node_modules/**/*', '.data/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
