import { useFonts } from 'expo-font';
import { HOME_SYSTEM_TYPE, type HomeTypography } from './homeTheme';

const outfitFonts = {
  Outfit_500Medium: require('./outfit/Outfit_500Medium.ttf'),
  Outfit_700Bold: require('./outfit/Outfit_700Bold.ttf'),
  Outfit_800ExtraBold: require('./outfit/Outfit_800ExtraBold.ttf'),
};

const outfitType: HomeTypography = {
  body: { fontFamily: 'Outfit_500Medium', fontWeight: 'normal' },
  label: { fontFamily: 'Outfit_700Bold', fontWeight: 'normal' },
  heading: { fontFamily: 'Outfit_800ExtraBold', fontWeight: 'normal' },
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
