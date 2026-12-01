import type { ImageSourcePropType } from 'react-native';

// Covers shipped with the app, for the sample books that exist only in the frontend (src/mock/books.ts). A book whose
// cover_image_path is one of these keys shows the bundled image instead of fetching one from the voice server.
// Images from Open Library (openlibrary.org).
export const bundledCovers: Record<string, ImageSourcePropType> = {
  'bundled/covers/gatsby.jpg': require('../../assets/images/covers/gatsby.jpg'),
  'bundled/covers/game-of-thrones.jpg': require('../../assets/images/covers/game-of-thrones.jpg'),
  'bundled/covers/lord-of-the-rings.jpg': require('../../assets/images/covers/lord-of-the-rings.jpg'),
  'bundled/covers/frankenstein.jpg': require('../../assets/images/covers/frankenstein.jpg'),
  'bundled/covers/sherlock.jpg': require('../../assets/images/covers/sherlock.jpg'),
};
