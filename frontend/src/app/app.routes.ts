import type { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth-guard';
import { landingGuard } from './core/auth/landing-guard';
import { unsavedChangesGuard } from './core/guards/unsaved-changes-guard';
import { nativeOnlyGuard } from './features/supermarkets/native-only-guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [landingGuard],
    loadComponent: () => import('./features/landing/landing').then((m) => m.Landing),
  },
  { path: 'signin', loadComponent: () => import('./features/signin/signin').then((m) => m.Signin) },
  { path: 'callback', loadComponent: () => import('./features/callback/oauth-callback').then((m) => m.OAuthCallback) },
  {
    path: 'recipes',
    canActivate: [authGuard],
    loadComponent: () => import('./features/recipes/recipes').then((m) => m.Recipes),
  },
  {
    path: 'recipes/:id',
    canActivate: [authGuard],
    loadComponent: () => import('./features/recipes/recipe-detail').then((m) => m.RecipeDetail),
  },
  {
    path: 'recipes/:id/edit',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/recipes/recipe-edit').then((m) => m.RecipeEdit),
  },
  {
    path: 'lists',
    canActivate: [authGuard],
    loadComponent: () => import('./features/lists/lists').then((m) => m.Lists),
  },
  {
    // Search links for one list (C7): optional ?supermarket=new-world or paknsave.
    path: 'lists/:listId/shop',
    canActivate: [authGuard],
    loadComponent: () => import('./features/search-links/search-links-page').then((m) => m.SearchLinksPage),
  },
  {
    // Send one list to a supermarket (Android app only).
    path: 'lists/:listId/send',
    canActivate: [authGuard, nativeOnlyGuard],
    loadComponent: () => import('./features/send/send-page').then((m) => m.SendPage),
  },
  {
    // Web Share Target lands here as GET /import?title=&text=&url=
    path: 'import',
    canActivate: [authGuard],
    loadComponent: () => import('./features/import/import').then((m) => m.Import),
  },
  {
    path: 'help',
    canActivate: [authGuard],
    loadComponent: () => import('./features/help/help').then((m) => m.Help),
  },
  {
    path: 'help/:topic',
    canActivate: [authGuard],
    loadComponent: () => import('./features/help/help').then((m) => m.Help),
  },
  {
    // Android app only (the avatar menu links here only there).
    path: 'about',
    canActivate: [authGuard],
    loadComponent: () => import('./features/about/about').then((m) => m.About),
  },
  {
    // Supermarket sign-in (Android app only: on the web the guard goes to the home page).
    path: 'supermarkets',
    canActivate: [authGuard, nativeOnlyGuard],
    loadComponent: () => import('./features/supermarkets/supermarkets-page').then((m) => m.SupermarketsPage),
  },
  {
    path: 'supermarkets/:supermarket/setup',
    canActivate: [authGuard, nativeOnlyGuard],
    loadComponent: () => import('./features/supermarkets/setup-page').then((m) => m.SetupPage),
  },
  {
    // Public download page for the Android app (C8); no sign-in needed.
    path: 'android',
    loadComponent: () => import('./features/android-download/android-download').then((m) => m.AndroidDownload),
  },
  { path: '**', redirectTo: 'recipes' },
];
