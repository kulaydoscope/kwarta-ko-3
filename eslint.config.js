import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'dev-dist/**/*',
      'node_modules/**/*',
      'src/**/*',
      'server/**/*',
      'supabase/**/*',
      '*.ts',
      '*.tsx',
      '*.js',
    ],
  },
  {
    ...firebaseRulesPlugin.configs['flat/recommended'],
    files: ['**/*.rules'],
  },
];
