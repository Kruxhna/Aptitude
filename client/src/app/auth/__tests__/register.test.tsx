const mockRegister = jest.fn();
const mockReplace = jest.fn();
const mockSetUser = jest.fn();
const mockState: any[] = [];
let mockStateIdx = 0;

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (initial: any) => {
      const idx = mockStateIdx++;
      if (!(idx in mockState)) mockState[idx] = initial;
      const setState = (val: any) => {
        mockState[idx] = typeof val === 'function' ? val(mockState[idx]) : val;
      };
      return [mockState[idx], setState];
    },
  };
});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: {} },
}));

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  ActivityIndicator: 'ActivityIndicator',
  TextInput: 'TextInput',
  Pressable: 'Pressable',
  StyleSheet: { create: (s: any) => s },
  Platform: { OS: 'web' },
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Svg: 'Svg',
  Path: 'Path',
  Circle: 'Circle',
}));

jest.mock('expo-router', () => ({
  Link: 'Link',
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock('../../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({
    colors: {},
    isDark: false,
    fontFamily: undefined,
  }),
}));

jest.mock('../../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));

jest.mock('../../../components/onboarding/OnboardingShell', () => ({
  OnboardingShell: 'OnboardingShell',
  OnboardingButton: 'OnboardingButton',
}));

jest.mock('../../../api', () => {
  const actual = jest.requireActual('../../../api');
  return {
    ...actual,
    api: { register: (...args: any[]) => mockRegister(...args), login: jest.fn() },
  };
});

jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: { getState: () => ({ setUserFromResponse: mockSetUser }) },
}));

import RegisterScreen from '../register';
import { ApiError } from '../../../api';

function collect(
  node: any,
  out: {
    texts: string[];
    inputs: Record<string, any>;
    pressables: Record<string, any>;
    buttons: Record<string, any>;
  }
) {
  if (node == null || typeof node === 'boolean') return;
  if (typeof node === 'string' || typeof node === 'number') {
    out.texts.push(String(node));
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((child) => collect(child, out));
    return;
  }
  if (node.type === 'TextInput' && node.props?.placeholder) {
    out.inputs[node.props.placeholder] = node.props;
  }
  if (node.type === 'Pressable' && node.props?.testID) {
    out.pressables[node.props.testID] = node.props;
  }
  if (node.type === 'OnboardingButton' && node.props?.testID) {
    out.buttons[node.props.testID] = node.props;
  }
  if (node.props?.children) {
    collect(node.props.children, out);
  }
}

describe('RegisterScreen UI & error surfacing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.length = 0;
  });

  function renderTree() {
    mockStateIdx = 0;
    const out: {
      texts: string[];
      inputs: Record<string, any>;
      pressables: Record<string, any>;
      buttons: Record<string, any>;
    } = { texts: [], inputs: {}, pressables: {}, buttons: {} };
    collect(RegisterScreen(), out);
    return out;
  }

  test('renders password hint and toggles password visibility', () => {
    let view = renderTree();
    expect(view.texts.join(' ')).toContain('At least 8 characters.');
    expect(view.inputs['Password'].secureTextEntry).toBe(true);

    view.pressables['toggle-password-visibility'].onPress();
    view = renderTree();
    expect(view.inputs['Password'].secureTextEntry).toBe(false);
  });

  test('renders specific 409 server error message instead of generic fallback', async () => {
    mockRegister.mockRejectedValueOnce(
      new ApiError('An account with this email already exists', 409, 'EMAIL_ALREADY_EXISTS')
    );

    let view = renderTree();
    view.inputs['Display name'].onChangeText('  krushna  ');
    view.inputs['Email'].onChangeText('  Test@Example.com  ');
    view.inputs['Password'].onChangeText('password123');
    view = renderTree();

    await view.buttons['register-submit'].onPress();
    const after = renderTree();

    expect(mockRegister).toHaveBeenCalledWith('test@example.com', 'password123', 'krushna');
    expect(after.texts.join(' ')).toContain('An account with this email already exists');
    expect(after.texts.join(' ')).not.toContain('Check your details and try again');
  });

  test('blocks short password client-side with matching 8-character message', async () => {
    let view = renderTree();
    view.inputs['Display name'].onChangeText('krushna');
    view.inputs['Email'].onChangeText('test@example.com');
    view.inputs['Password'].onChangeText('short');
    view = renderTree();

    await view.buttons['register-submit'].onPress();
    const after = renderTree();

    expect(mockRegister).not.toHaveBeenCalled();
    expect(after.texts.join(' ')).toContain('Password must be at least 8 characters');
  });
});
