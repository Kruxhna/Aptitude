import { useFonts } from 'expo-font';
import { HOME_SYSTEM_TYPE, type HomeTypography } from './homeTheme';

const outfitFonts = {
  OutfitMedium: require('./outfit/Outfit_500Medium.ttf'),
  OutfitBold: require('./outfit/Outfit_700Bold.ttf'),
  OutfitExtraBold: require('./outfit/Outfit_800ExtraBold.ttf'),
};

const outfitType: HomeTypography = {
  body: { fontFamily: 'OutfitMedium', fontWeight: 'normal' },
  label: { fontFamily: 'OutfitBold', fontWeight: 'normal' },
  heading: { fontFamily: 'OutfitExtraBold', fontWeight: 'normal' },
};

export function useHomeTypography(accessibilityFont?: string): HomeTypography {
  const [outfitLoaded] = useFonts(outfitFonts);

  if (accessibilityFont) {
    return {
      body: { ...HOME_SYSTEM_TYPE.body, fontFamily: accessibilityFont },
      label: { ...HOME_SYSTEM_TYPE.label, fontFamily: accessibilityFont },
      heading: { ...HOME_SYSTEM_TYPE.heading, fontFamily: accessibilityFont },
    };
  }

  return outfitLoaded ? outfitType : HOME_SYSTEM_TYPE;
}
