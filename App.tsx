import { BlurView } from 'expo-blur';
import Constants from 'expo-constants';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';

const SUPPORT_EMAIL = 'devendrakoduru008@gmail.com';

function getRecipeWebsiteUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_RECIPE_WEBSITE_URL?.trim();
  if (configuredUrl) {
    return configuredUrl.replace(/\/+$/, '');
  }
  if (Platform.OS === 'web') {
    const { hostname, origin, port, protocol } = globalThis.location;
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
    const isExpoPort = ['8081', '8082', '8083', '19006'].includes(port);
    if (isLocalHost || isExpoPort) {
      return `${protocol}//${hostname}:3001`;
    }
    return origin;
  }
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return host ? `http://${host}:3001` : null;
}

type Food = {
  id: string;
  name: string;
  restaurant: string;
  category: string;
  price: number;
  rating: string;
  time: string;
  image: string;
  tag: string;
  localities: string[];
};

const foods: Food[] = [
  {
    id: 'hyderabadi-biryani',
    name: 'Hyderabadi dum biryani',
    restaurant: 'Shah Ghouse',
    category: 'Biryani',
    price: 289,
    rating: '4.9',
    time: '30–40 min',
    image: 'https://images.unsplash.com/photo-1563379091339-03246963d96c?auto=format&fit=crop&w=700&q=85',
    tag: 'CITY CLASSIC',
    localities: ['banjara hills', 'tolichowki', 'old city', 'gachibowli'],
  },
  {
    id: 'masala-dosa',
    name: 'Ghee podi masala dosa',
    restaurant: 'Taj Mahal Hotel',
    category: 'South Indian',
    price: 180,
    rating: '4.8',
    time: '20–30 min',
    image: 'https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=700&q=85',
    tag: 'CRISP & GOLDEN',
    localities: ['abids', 'begumpet', 'madhapur', 'hitech city'],
  },
  {
    id: 'andhra-meals',
    name: 'Andhra veg meals',
    restaurant: 'Rayalaseema Ruchulu',
    category: 'South Indian',
    price: 249,
    rating: '4.9',
    time: '25–35 min',
    image: 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=700&q=85',
    tag: 'COMFORT FOOD',
    localities: ['banjara hills', 'jubilee hills', 'madhapur', 'kondapur'],
  },
  {
    id: 'irani-chai',
    name: 'Irani chai & Osmania biscuits',
    restaurant: 'Nimrah Cafe',
    category: 'Tea & snacks',
    price: 99,
    rating: '4.8',
    time: '15–25 min',
    image: 'https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=700&q=85',
    tag: 'LOCAL FAVORITE',
    localities: ['charminar', 'old city', 'abids'],
  },
  {
    id: 'haleem',
    name: 'Hyderabadi mutton haleem',
    restaurant: 'Pista House',
    category: 'Hyderabadi',
    price: 329,
    rating: '4.7',
    time: '30–40 min',
    image: 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=700&q=85',
    tag: 'SLOW COOKED',
    localities: ['charminar', 'old city', 'gachibowli', 'kondapur'],
  },
];

const categories = [
  { name: 'All', emoji: '✨' },
  { name: 'Hyderabadi', emoji: '🍛' },
  { name: 'Biryani', emoji: '🍚' },
  { name: 'South Indian', emoji: '🥞' },
  { name: 'Tea & snacks', emoji: '🫖' },
];

type Tab = 'Home' | 'Search' | 'Bag' | 'Orders' | 'Profile';
type AuthMode = 'login' | 'signup';
type ActiveOrder = {
  count: number;
  total: number;
  eta: string;
  riderName: string;
  demoId: string;
};

function formatPrice(amount: number) {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

type ApiPayload = {
  clientId?: string | null;
  user?: {
    name: string;
    email: string;
    address?: string;
    avatarDataUrl?: string | null;
  };
  welcomeEmail?: {
    status: 'sent' | 'not-configured' | 'failed';
  };
  message?: string;
  error?: string;
};

type GoogleCredentialResponse = {
  credential: string;
};

type GoogleIdentityApi = {
  initialize: (options: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme: 'outline';
      size: 'large';
      text: 'continue_with';
      shape: 'rectangular';
      width: number;
    },
  ) => void;
};

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleIdentityApi;
      };
    };
  }
}

let googleIdentityScriptPromise: Promise<void> | null = null;

function loadGoogleIdentity() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google sign-in is available on the website only.'));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (googleIdentityScriptPromise) {
    return googleIdentityScriptPromise;
  }

  googleIdentityScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      googleIdentityScriptPromise = null;
      reject(new Error('Google sign-in did not finish loading. Please try again.'));
    };
    script.onerror = () => {
      googleIdentityScriptPromise = null;
      reject(new Error('Could not load Google sign-in. Check your connection and try again.'));
    };
    document.head.appendChild(script);
  });
  return googleIdentityScriptPromise;
}

async function recipeApi(path: string, options: RequestInit = {}): Promise<ApiPayload> {
  const baseUrl = getRecipeWebsiteUrl();
  if (!baseUrl) {
    throw new Error('Set EXPO_PUBLIC_RECIPE_WEBSITE_URL to your recipe server URL.');
  }
  const headers = new Headers(options.headers);
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  const payload = (await response.json()) as ApiPayload;
  if (!response.ok) {
    throw new Error(payload.error || 'The account request could not be completed.');
  }
  return payload;
}

function accountErrorMessage(error: unknown) {
  if (error instanceof TypeError) {
    return 'Cannot reach the account server. Start the recipe server and check its allowed app origins.';
  }
  return error instanceof Error ? error.message : 'The account request could not be completed.';
}

export default function App() {
  const { width: windowWidth } = useWindowDimensions();
  const isWideScreen = windowWidth >= 760;
  const desktopColumns = windowWidth >= 1000 ? 4 : 3;
  const desktopContentWidth = Math.min(windowWidth, 1160);
  const desktopFoodCardWidth = Math.floor(
    (desktopContentWidth - 32 - (desktopColumns - 1) * 12) / desktopColumns,
  );
  const desktopNavWidth = Math.min(windowWidth - 40, 680);
  const [activeTab, setActiveTab] = useState<Tab>('Home');
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [favorites, setFavorites] = useState<string[]>([]);
  const [activeOrder, setActiveOrder] = useState<ActiveOrder | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [passwordResetStep, setPasswordResetStep] = useState<'request' | 'verify' | null>(null);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [signupNotice, setSignupNotice] = useState('');
  const [profileError, setProfileError] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordResetCode, setPasswordResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [address, setAddress] = useState('Banjara Hills, Hyderabad, Telangana');
  const [addressDraft, setAddressDraft] = useState(address);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileAddressDraft, setProfileAddressDraft] = useState('');
  const [profileAvatarDraft, setProfileAvatarDraft] = useState<string | null>(null);
  const [profileModalVisible, setProfileModalVisible] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const float = useRef(new Animated.Value(0)).current;
  const entrance = useRef(new Animated.Value(0)).current;
  const authRequestInProgress = useRef(false);

  useEffect(() => {
    let active = true;
    recipeApi('/api/me')
      .then((result) => {
        if (active && result.user) {
          setSignedIn(true);
          setName(result.user.name);
          setEmail(result.user.email);
          setAddress(result.user.address || 'Banjara Hills, Hyderabad, Telangana');
          setAvatarDataUrl(result.user.avatarDataUrl ?? null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setAuthError(accountErrorMessage(error));
        }
      })
      .finally(() => {
        if (active) {
          setAuthLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    Animated.spring(entrance, {
      toValue: 1,
      damping: 18,
      stiffness: 90,
      useNativeDriver: true,
    }).start();
    const floating = Animated.loop(
      Animated.sequence([
        Animated.timing(float, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(float, {
          toValue: 0,
          duration: 1800,
          useNativeDriver: true,
        }),
      ]),
    );
    floating.start();
    return () => floating.stop();
  }, [entrance, float]);

  const filteredFoods = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const normalizedAddress = address.toLowerCase();
    const nearbyFoods = foods.filter((food) =>
      food.localities.some((locality) => normalizedAddress.includes(locality)),
    );
    const isHyderabad =
      normalizedAddress.includes('hyderabad') ||
      normalizedAddress.includes('telangana') ||
      nearbyFoods.length > 0;
    const availableFoods = nearbyFoods.length > 0 ? nearbyFoods : isHyderabad ? foods : [];
    return availableFoods.filter((food) => {
      const matchesCategory = category === 'All' || food.category === category;
      const matchesQuery =
        !normalizedQuery ||
        `${food.name} ${food.restaurant} ${food.category}`.toLowerCase().includes(normalizedQuery);
      const matchesFavorites = !showFavoritesOnly || favorites.includes(food.id);
      return matchesCategory && matchesQuery && matchesFavorites;
    });
  }, [address, category, favorites, query, showFavoritesOnly]);

  const itemCount = Object.values(quantities).reduce((sum, quantity) => sum + quantity, 0);
  const subtotal = foods.reduce(
    (sum, food) => sum + food.price * (quantities[food.id] ?? 0),
    0,
  );
  const deliveryFee = subtotal > 0 ? 35 : 0;
  const total = subtotal + deliveryFee;

  const updateQuantity = (foodId: string, change: number) => {
    setQuantities((current) => {
      const next = (current[foodId] ?? 0) + change;
      if (next <= 0) {
        const { [foodId]: _removed, ...remaining } = current;
        return remaining;
      }
      return { ...current, [foodId]: next };
    });
  };

  const toggleFavorite = (foodId: string) => {
    setFavorites((current) =>
      current.includes(foodId)
        ? current.filter((favorite) => favorite !== foodId)
        : [...current, foodId],
    );
  };

  const contactSupport = async () => {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Luma Eats support')}`;
    if (await Linking.canOpenURL(url)) {
      await Linking.openURL(url);
    } else {
      Alert.alert('We’re here to help', `Email us at ${SUPPORT_EMAIL}`);
    }
  };

  const openProfileEditor = () => {
    setProfileNameDraft(name);
    setProfileAddressDraft(address);
    setProfileAvatarDraft(avatarDataUrl);
    setProfileError('');
    setProfileModalVisible(true);
  };

  const chooseProfilePhoto = async () => {
    setProfileBusy(true);
    setProfileError('');
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setProfileError('Allow photo library access to choose a profile picture.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });
      if (result.canceled) {
        return;
      }
      const photo = result.assets[0];
      if (!photo.base64) {
        throw new Error('The selected photo could not be read. Please choose another image.');
      }
      const mimeType = photo.mimeType || 'image/jpeg';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw new Error('Choose a JPEG, PNG, or WebP photo.');
      }
      const dataUrl = `data:${mimeType};base64,${photo.base64}`;
      if (dataUrl.length > 650_000) {
        throw new Error('Choose a smaller photo (under 500 KB) and try again.');
      }
      setProfileAvatarDraft(dataUrl);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Could not choose that photo.');
    } finally {
      setProfileBusy(false);
    }
  };

  const saveProfile = async () => {
    const nextName = profileNameDraft.trim();
    const nextAddress = profileAddressDraft.trim();
    if (!nextName || nextName.length > 80) {
      setProfileError('Enter a name between 1 and 80 characters.');
      return;
    }
    if (!nextAddress) {
      setProfileError('Enter a delivery address to keep your account in sync.');
      return;
    }
    if (nextAddress.length > 200) {
      setProfileError('Keep your address under 200 characters.');
      return;
    }
    setProfileBusy(true);
    setProfileError('');
    try {
      const result = await recipeApi('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: nextName,
          address: nextAddress,
          avatarDataUrl: profileAvatarDraft,
        }),
      });
      if (!result.user) {
        throw new Error('The account server returned an invalid profile.');
      }
      setName(result.user.name);
      setEmail(result.user.email);
      setAddress(result.user.address || 'Banjara Hills, Hyderabad, Telangana');
      setAddressDraft(result.user.address || 'Banjara Hills, Hyderabad, Telangana');
      setAvatarDataUrl(result.user.avatarDataUrl ?? null);
      setProfileModalVisible(false);
    } catch (error) {
      setProfileError(accountErrorMessage(error));
    } finally {
      setProfileBusy(false);
    }
  };

  const openRecipeWebsite = async () => {
    const accountServerUrl = getRecipeWebsiteUrl();
    if (!accountServerUrl) {
      Alert.alert(
        'Recipe website unavailable',
        'Set EXPO_PUBLIC_RECIPE_WEBSITE_URL to your deployed website URL.',
      );
      return;
    }
    const url = `${accountServerUrl}/recipes`;
    if (Platform.OS === 'web') {
      globalThis.location.assign(url);
      return;
    }
    try {
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert(
        'Could not open the recipe website',
        error instanceof Error ? error.message : 'Please check the website URL and try again.',
      );
    }
  };

  const placeOrder = () => {
    if (itemCount === 0) {
      Alert.alert('Your bag is looking a little empty', 'Add something delicious to get started.');
      return;
    }
    setActiveOrder({
      count: itemCount,
      total,
      eta: '25–35 min',
      riderName: 'Ravi K. (demo)',
      demoId: 'DEMO-01',
    });
    Alert.alert('Demo order placed', 'This sample order is not sent to a restaurant or delivery partner.');
    setQuantities({});
    setActiveTab('Orders');
  };

  const submitAuth = async () => {
    if (authRequestInProgress.current) {
      return;
    }
    if (!email.trim() || !password) {
      setAuthError('Enter your email and password to continue.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setAuthError('Enter a valid email address to continue.');
      return;
    }
    if (authMode === 'signup' && (!name.trim() || password.length < 8)) {
      setAuthError('Enter your name and choose a password with at least 8 characters.');
      return;
    }
    authRequestInProgress.current = true;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const result = await recipeApi(`/api/${authMode === 'signup' ? 'signup' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify({
          ...(authMode === 'signup' ? { name: name.trim() } : {}),
          email: email.trim(),
          password,
        }),
      });
      if (!result.user) {
        throw new Error('The account server returned an invalid response.');
      }
      setName(result.user.name);
      setEmail(result.user.email);
      setAddress(result.user.address || 'Banjara Hills, Hyderabad, Telangana');
      setAvatarDataUrl(result.user.avatarDataUrl ?? null);
      setPassword('');
      setSignedIn(true);
      setAuthError('');
      if (authMode === 'signup') {
        setSignupNotice(result.welcomeEmail?.status === 'sent'
          ? 'Welcome! A greeting email is on its way to your inbox.'
          : result.welcomeEmail?.status === 'not-configured'
            ? 'Account created. Greeting emails are not configured yet.'
            : 'Account created, but the greeting email could not be sent.');
      } else {
        setSignupNotice('');
      }
    } catch (error) {
      setAuthError(accountErrorMessage(error));
    } finally {
      authRequestInProgress.current = false;
      setAuthBusy(false);
    }
  };

  const requestPasswordReset = async () => {
    const normalizedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setAuthError('Enter a valid email address to continue.');
      return;
    }
    if (authRequestInProgress.current) {
      return;
    }
    authRequestInProgress.current = true;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const result = await recipeApi('/api/password-reset/request', {
        method: 'POST',
        body: JSON.stringify({ email: normalizedEmail }),
      });
      setEmail(normalizedEmail);
      setPasswordResetStep('verify');
      setAuthNotice(result.message || 'If an account exists for that email, a reset code will be sent. Check your inbox and spam folder.');
    } catch (error) {
      setAuthError(accountErrorMessage(error));
    } finally {
      authRequestInProgress.current = false;
      setAuthBusy(false);
    }
  };

  const confirmPasswordReset = async () => {
    if (!/^\d{6}$/.test(passwordResetCode.trim())) {
      setAuthError('Enter the 6-digit verification code from your email.');
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setAuthError('Choose a password with 8 to 128 characters.');
      return;
    }
    if (authRequestInProgress.current) {
      return;
    }
    authRequestInProgress.current = true;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const result = await recipeApi('/api/password-reset/confirm', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          code: passwordResetCode.trim(),
          password: newPassword,
        }),
      });
      setPasswordResetStep(null);
      setPasswordResetCode('');
      setNewPassword('');
      setPassword('');
      setAuthMode('login');
      setAuthNotice(result.message || 'Your password has been reset. Please sign in with your new password.');
    } catch (error) {
      setAuthError(accountErrorMessage(error));
    } finally {
      authRequestInProgress.current = false;
      setAuthBusy(false);
    }
  };

  const signInWithGoogle = useCallback(async (credential: string) => {
    if (!credential || authRequestInProgress.current) {
      return;
    }
    authRequestInProgress.current = true;
    setAuthBusy(true);
    setAuthError('');
    try {
      const result = await recipeApi('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ credential }),
      });
      if (!result.user) {
        throw new Error('The account server returned an invalid response.');
      }
      setName(result.user.name);
      setEmail(result.user.email);
      setAddress(result.user.address || 'Banjara Hills, Hyderabad, Telangana');
      setAvatarDataUrl(result.user.avatarDataUrl ?? null);
      setSignedIn(true);
      setAuthError('');
      setSignupNotice(result.welcomeEmail?.status === 'sent'
        ? 'Welcome! A greeting email is on its way to your inbox.'
        : result.welcomeEmail?.status === 'not-configured'
          ? 'Account created. Greeting emails are not configured yet.'
          : result.welcomeEmail?.status === 'failed'
            ? 'Account created, but the greeting email could not be sent.'
            : '');
    } catch (error) {
      setAuthError(accountErrorMessage(error));
    } finally {
      authRequestInProgress.current = false;
      setAuthBusy(false);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }
    let active = true;
    recipeApi('/api/auth/google/config')
      .then(async (result) => {
        if (!active || !result.clientId) {
          return;
        }
        await loadGoogleIdentity();
        if (active) {
          setGoogleClientId(result.clientId);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setAuthError(accountErrorMessage(error));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || !googleClientId || authLoading || signedIn || passwordResetStep !== null) {
      return;
    }
    const googleIdentity = window.google?.accounts?.id;
    const button = document.getElementById('google-signin-button');
    if (!googleIdentity || !button) {
      queueMicrotask(() => {
        setAuthError('Google sign-in did not finish loading. Please refresh and try again.');
      });
      return;
    }
    googleIdentity.initialize({
      client_id: googleClientId,
      callback: ({ credential }) => {
        void signInWithGoogle(credential);
      },
    });
    googleIdentity.renderButton(button, {
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'rectangular',
      width: Math.max(120, Math.floor(button.clientWidth)),
    });
  }, [authLoading, googleClientId, passwordResetStep, signedIn, signInWithGoogle]);

  const signOut = async () => {
    try {
      await recipeApi('/api/logout', { method: 'POST' });
      setSignedIn(false);
      setAuthMode('login');
      setPassword('');
      setAuthError('');
      setSignupNotice('');
    } catch (error) {
      Alert.alert('Could not sign out', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const openLocationPicker = () => {
    setAddressDraft(address);
    setLocationModalVisible(true);
  };

  const saveAddress = async () => {
    const nextAddress = addressDraft.trim();
    if (!nextAddress) {
      Alert.alert('Add a delivery address', 'Enter a neighborhood or city to see nearby demo restaurants.');
      return;
    }
    try {
      const result = await recipeApi('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ address: nextAddress }),
      });
      if (!result.user) {
        throw new Error('The account server returned an invalid profile.');
      }
      setAddress(result.user.address || nextAddress);
      setAddressDraft(result.user.address || nextAddress);
      setLocationModalVisible(false);
      setActiveTab('Home');
    } catch (error) {
      Alert.alert('Could not save your address', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const useCurrentLocation = async () => {
    setLocationBusy(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert('Location permission needed', 'Allow location access or enter your address manually.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({});
      const places = await Location.reverseGeocodeAsync(position.coords);
      const place = places[0];
      if (!place) {
        throw new Error('Could not identify your current neighborhood. Enter it manually.');
      }
      const locality = place.district || place.subregion || place.name;
      const city = place.city || place.region;
      const detectedAddress = [locality, city, place.region].filter(Boolean).join(', ');
      setAddressDraft(detectedAddress);
    } catch (error) {
      Alert.alert('Could not find your location', error instanceof Error ? error.message : 'Enter your address manually.');
    } finally {
      setLocationBusy(false);
    }
  };

  const contentStyle = {
    opacity: entrance,
    transform: [
      {
        translateY: entrance.interpolate({
          inputRange: [0, 1],
          outputRange: [18, 0],
        }),
      },
    ],
  };

  if (!signedIn) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <LinearGradient
          colors={['#f5e9dd', '#f8f6f2', '#e7eee8']}
          style={styles.authBackground}
        >
          <KeyboardAvoidingView
            style={styles.authKeyboard}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView contentContainerStyle={styles.authScroll} keyboardShouldPersistTaps="handled">
              <View style={styles.authCard}>
                <LinearGradient colors={['#9D513A', '#542F2B']} style={styles.authLogo}>
                  <Ionicons name="sparkles" size={24} color="#FFE6C9" />
                </LinearGradient>
                <Text style={styles.authBrand}>luma</Text>
                <Text style={styles.authEyebrow}>A LITTLE MORE DELICIOUS</Text>
                <Text style={styles.authTitle}>
                  {passwordResetStep !== null
                    ? 'Reset your password.'
                    : authMode === 'signup'
                      ? 'Make yourself at home.'
                      : 'Good food starts here.'}
                </Text>
                <Text style={styles.authSubtitle}>
                  {passwordResetStep !== null
                    ? 'We’ll verify your email before you choose a new password.'
                    : 'Sign in or create an account to explore Hyderabad’s local demo menu.'}
                </Text>
                {passwordResetStep === null && (
                  <View style={styles.authModeRow}>
                    {(['login', 'signup'] as const).map((mode) => (
                      <Pressable
                        key={mode}
                        accessibilityRole="button"
                        accessibilityState={{ selected: authMode === mode }}
                        onPress={() => {
                          setAuthMode(mode);
                          setAuthError('');
                          setAuthNotice('');
                        }}
                        style={[styles.authModeButton, authMode === mode && styles.authModeButtonSelected]}
                      >
                        <Text style={[styles.authModeText, authMode === mode && styles.authModeTextSelected]}>
                          {mode === 'login' ? 'Sign in' : 'Create account'}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                {authLoading ? (
                  <View style={styles.authLoading}>
                    <ActivityIndicator color={colors.coral} />
                    <Text style={styles.authLoadingText}>Checking your account…</Text>
                  </View>
                ) : (
                  <>
                    {passwordResetStep === null && authMode === 'signup' && (
                      <>
                        <Text style={styles.inputLabel}>YOUR NAME</Text>
                        <TextInput
                          accessibilityLabel="Your name"
                          value={name}
                          onChangeText={setName}
                          placeholder="Asha Rao"
                          placeholderTextColor="#AAA39C"
                          autoComplete="name"
                          style={styles.authInput}
                          returnKeyType="next"
                        />
                      </>
                    )}
                    <Text style={styles.inputLabel}>EMAIL ADDRESS</Text>
                    <TextInput
                      accessibilityLabel="Email address"
                      value={email}
                      onChangeText={setEmail}
                      placeholder="you@example.com"
                      placeholderTextColor="#AAA39C"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoComplete="email"
                      style={styles.authInput}
                      returnKeyType="next"
                    />
                    {passwordResetStep === null ? (
                      <>
                        <Text style={[styles.inputLabel, styles.passwordLabel]}>PASSWORD</Text>
                        <TextInput
                          accessibilityLabel="Password"
                          value={password}
                          onChangeText={setPassword}
                          placeholder={authMode === 'signup' ? 'At least 8 characters' : 'Your password'}
                          placeholderTextColor="#AAA39C"
                          secureTextEntry
                          autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                          style={styles.authInput}
                          onSubmitEditing={submitAuth}
                        />
                      </>
                    ) : passwordResetStep === 'verify' ? (
                      <>
                        <Text style={[styles.inputLabel, styles.passwordLabel]}>EMAIL VERIFICATION CODE</Text>
                        <TextInput
                          accessibilityLabel="Email verification code"
                          value={passwordResetCode}
                          onChangeText={setPasswordResetCode}
                          placeholder="6-digit code"
                          placeholderTextColor="#AAA39C"
                          keyboardType="number-pad"
                          autoComplete="one-time-code"
                          maxLength={6}
                          style={styles.authInput}
                        />
                        <Text style={[styles.inputLabel, styles.passwordLabel]}>NEW PASSWORD</Text>
                        <TextInput
                          accessibilityLabel="New password"
                          value={newPassword}
                          onChangeText={setNewPassword}
                          placeholder="At least 8 characters"
                          placeholderTextColor="#AAA39C"
                          secureTextEntry
                          autoComplete="new-password"
                          maxLength={128}
                          style={styles.authInput}
                          onSubmitEditing={confirmPasswordReset}
                        />
                      </>
                    ) : null}
                    {!!authError && <Text style={styles.authError}>{authError}</Text>}
                    {!!authNotice && <Text style={styles.authNotice}>{authNotice}</Text>}
                    <Pressable
                      accessibilityRole="button"
                      disabled={authBusy}
                      onPress={
                        passwordResetStep === 'request'
                          ? requestPasswordReset
                          : passwordResetStep === 'verify'
                            ? confirmPasswordReset
                            : submitAuth
                      }
                      style={[styles.authSubmit, authBusy && styles.authSubmitDisabled]}
                    >
                      {authBusy ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <>
                          <Text style={styles.authSubmitText}>
                            {passwordResetStep === 'request'
                              ? 'Send verification code'
                              : passwordResetStep === 'verify'
                                ? 'Update password'
                                : authMode === 'signup'
                                  ? 'Create your account'
                                  : 'Continue with email'}
                          </Text>
                          <Feather name="arrow-right" size={16} color="#fff" />
                        </>
                      )}
                    </Pressable>
                    {passwordResetStep === null && authMode === 'login' && (
                      <Pressable
                        accessibilityRole="button"
                        disabled={authBusy}
                        onPress={() => {
                          setPasswordResetStep('request');
                          setPasswordResetCode('');
                          setNewPassword('');
                          setAuthError('');
                          setAuthNotice('');
                        }}
                        style={styles.forgotPasswordButton}
                      >
                        <Text style={styles.forgotPasswordText}>Forgot password?</Text>
                      </Pressable>
                    )}
                    {passwordResetStep !== null && (
                      <Pressable
                        accessibilityRole="button"
                        disabled={authBusy}
                        onPress={() => {
                          setPasswordResetStep(null);
                          setPasswordResetCode('');
                          setNewPassword('');
                          setAuthError('');
                          setAuthNotice('');
                        }}
                        style={styles.forgotPasswordButton}
                      >
                        <Text style={styles.forgotPasswordText}>Back to sign in</Text>
                      </Pressable>
                    )}
                    {passwordResetStep === null && Platform.OS === 'web' && googleClientId && (
                      <>
                        <View style={styles.googleDivider}>
                          <View style={styles.googleDividerLine} />
                          <Text style={styles.googleDividerText}>or continue with</Text>
                          <View style={styles.googleDividerLine} />
                        </View>
                        <View nativeID="google-signin-button" style={styles.googleSignInButton} />
                      </>
                    )}
                    <Text style={styles.authDisclaimer}>
                      Your account is shared with The Gathered Table recipe website.
                    </Text>
                  </>
                )}
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </LinearGradient>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      {activeTab === 'Home' && (
        <Animated.View style={[styles.flex, contentStyle]}>
          <ScrollView
            contentContainerStyle={[styles.homeContent, isWideScreen && styles.wideHomeContent]}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <View>
                <Text style={styles.eyebrow}>
                  GOOD EVENING, CHEF {name.trim().split(/\s+/)[0].toUpperCase()}
                </Text>
                <Pressable
                  onPress={openLocationPicker}
                  style={styles.locationRow}
                  accessibilityRole="button"
                  accessibilityLabel="Change delivery location"
                >
                  <Ionicons name="location" size={16} color={colors.ink} />
                  <Text numberOfLines={1} style={styles.locationText}>{address}</Text>
                  <Feather name="chevron-down" size={15} color={colors.ink} />
                </Pressable>
              </View>
              <Pressable
                onPress={() => setActiveTab('Profile')}
                style={styles.avatarButton}
                accessibilityLabel="Open profile"
              >
                {avatarDataUrl ? (
                  <Image source={{ uri: avatarDataUrl }} style={styles.avatar} />
                ) : (
                  <LinearGradient colors={['#f7ad79', '#dc6848']} style={styles.avatar}>
                    <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>
                  </LinearGradient>
                )}
                <View style={styles.onlineDot} />
              </Pressable>
            </View>

            <View style={styles.brandLine}>
              <Text style={styles.brand}>luma</Text>
              <View style={styles.brandSparkle}>
                <Ionicons name="sparkles" size={15} color={colors.coral} />
              </View>
              <Text style={styles.brandSubtitle}>A little more delicious.</Text>
            </View>

            {!!signupNotice && (
             <View style={styles.signupNotice} accessibilityRole="alert">
               <View style={styles.signupNoticeCopy}>
                 <Ionicons name="mail-outline" size={18} color={colors.coral} />
                 <Text style={styles.signupNoticeText}>{signupNotice}</Text>
               </View>
               <Pressable
                 accessibilityRole="button"
                 accessibilityLabel="Dismiss welcome email message"
                 onPress={() => setSignupNotice('')}
                 hitSlop={10}
               >
                 <Ionicons name="close" size={18} color={colors.muted} />
               </Pressable>
             </View>
            )}

            <View style={[styles.heroWrap, isWideScreen && styles.wideHeroWrap]}>
              <ImageBackground
                source={{
                  uri: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1200&q=90',
                }}
                style={styles.heroImage}
                imageStyle={styles.heroImageStyle}
              >
                <LinearGradient
                  colors={['rgba(24,28,26,0.12)', 'rgba(24,28,26,0.88)']}
                  locations={[0.08, 1]}
                  style={styles.heroShade}
                >
                  <View style={styles.heroCopy}>
                    <View style={styles.heroPill}>
                      <Ionicons name="sparkles" size={12} color="#ffdcaa" />
                      <Text style={styles.heroPillText}>TONIGHT’S LITTLE JOY</Text>
                    </View>
                    <Text style={styles.heroTitle}>Good food.{'\n'}Better mood.</Text>
                    <Text style={styles.heroCaption}>Your next favorite is just a tap away.</Text>
                    <Pressable
                      onPress={() => {
                        setCategory('All');
                        setActiveTab('Search');
                      }}
                      style={styles.heroButton}
                    >
                      <Text style={styles.heroButtonText}>Find your flavor</Text>
                      <Feather name="arrow-up-right" size={16} color={colors.ink} />
                    </Pressable>
                  </View>
                  <Animated.View
                    style={[
                      styles.deliveryFloat,
                      {
                        transform: [
                          {
                            translateY: float.interpolate({
                              inputRange: [0, 1],
                              outputRange: [0, -7],
                            }),
                          },
                        ],
                      },
                    ]}
                  >
                    <BlurView intensity={50} tint="light" style={styles.deliveryGlass}>
                      <View style={styles.deliveryIcon}>
                        <Ionicons name="bicycle" size={17} color={colors.coral} />
                      </View>
                      <View>
                        <Text style={styles.deliveryTime}>20–30 min</Text>
                        <Text style={styles.deliveryLabel}>at your door</Text>
                      </View>
                    </BlurView>
                  </Animated.View>
                </LinearGradient>
              </ImageBackground>
            </View>

            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.sectionTitle}>What sounds good?</Text>
                <Text style={styles.sectionSubtitle}>A little something for every craving.</Text>
              </View>
              <Pressable onPress={() => setActiveTab('Search')} style={styles.roundAction}>
                <Feather name="sliders" size={16} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.categories}
            >
              {categories.map((item) => {
                const selected = category === item.name;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    key={item.name}
                    onPress={() => {
                      setCategory(item.name);
                      setShowFavoritesOnly(false);
                    }}
                    style={[styles.categoryChip, selected && styles.categoryChipSelected]}
                  >
                    <Text style={styles.categoryEmoji}>{item.emoji}</Text>
                    <Text style={[styles.categoryText, selected && styles.categoryTextSelected]}>
                      {item.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={[styles.sectionHeading, styles.foodHeading]}>
              <View>
                <Text style={styles.sectionTitle}>Made for you</Text>
                <Text style={styles.sectionSubtitle}>Hyderabad demo menus near you.</Text>
              </View>
              <Pressable onPress={() => setActiveTab('Search')} style={styles.seeAll}>
                <Text style={styles.seeAllText}>See all</Text>
                <Feather name="arrow-right" size={14} color={colors.coral} />
              </Pressable>
            </View>
            {filteredFoods.length > 0 ? (
              <ScrollView
                horizontal={!isWideScreen}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.foodRail, isWideScreen && styles.foodGrid]}
              >
                {filteredFoods.map((food) => (
                  <FoodCard
                    key={food.id}
                    food={food}
                    quantity={quantities[food.id] ?? 0}
                    favorite={favorites.includes(food.id)}
                    cardWidth={isWideScreen ? desktopFoodCardWidth : undefined}
                    onAdd={() => updateQuantity(food.id, 1)}
                    onFavorite={() => toggleFavorite(food.id)}
                  />
                ))}
              </ScrollView>
            ) : (
              <Text style={styles.emptyHint}>Nothing here just yet. Try another craving.</Text>
            )}

            {filteredFoods[0] ? (
              <View style={styles.restaurantBanner}>
                <Image source={{ uri: filteredFoods[0].image }} style={styles.restaurantImage} />
                <View style={styles.restaurantCopy}>
                  <Text style={styles.restaurantEyebrow}>NEAR {address.split(',')[0].toUpperCase()}</Text>
                  <Text style={styles.restaurantName}>{filteredFoods[0].restaurant}</Text>
                  <View style={styles.restaurantMeta}>
                    <Ionicons name="star" size={13} color="#E99A55" />
                    <Text style={styles.restaurantMetaText}>{filteredFoods[0].rating}</Text>
                    <Text style={styles.metaDot}>·</Text>
                    <Text style={styles.restaurantMetaText}>Sample restaurant</Text>
                  </View>
                </View>
                <Ionicons name="arrow-forward" size={17} color={colors.muted} />
              </View>
            ) : (
              <Text style={styles.emptyHint}>
                No Hyderabad demo restaurants match this location. Try a Hyderabad neighborhood.
              </Text>
            )}
            <Pressable
              onPress={openRecipeWebsite}
              style={styles.recipeHomeBanner}
            >
              <LinearGradient
                colors={['#9D513A', '#542F2B']}
                style={styles.recipeHomeIcon}
              >
                <Ionicons name="book" size={21} color="#FFE6C9" />
              </LinearGradient>
              <View style={styles.recipeHomeCopy}>
                <Text style={styles.recipeHomeEyebrow}>THE GATHERED TABLE</Text>
                <Text style={styles.recipeHomeTitle}>Cook something lovely.</Text>
                <Text style={styles.recipeHomeSubtitle}>See the recipes on our website</Text>
              </View>
              <Feather name="arrow-up-right" size={17} color={colors.coral} />
            </Pressable>
            <Text style={styles.footerNote}>Hyderabad sample menus · orders are demo-only ♡</Text>
          </ScrollView>
        </Animated.View>
      )}

      {activeTab === 'Search' && (
        <View style={styles.flex}>
          <ScrollView contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}>
            <PageHeader title="Find your flavor" subtitle="Good things are closer than you think." />
            <View style={styles.searchBox}>
              <Feather name="search" size={19} color={colors.muted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Dish, restaurant, or craving..."
                placeholderTextColor="#A6A39F"
                style={styles.searchInput}
                returnKeyType="search"
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery('')} accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={19} color={colors.muted} />
                </Pressable>
              )}
            </View>
            <Text style={styles.resultLabel}>
              {showFavoritesOnly
                ? `${filteredFoods.length} saved favorites`
                : query
                  ? `${filteredFoods.length} delicious finds`
                  : 'POPULAR RIGHT NOW'}
            </Text>
            {filteredFoods.length > 0 ? (
              filteredFoods.map((food) => (
                <FoodRow
                  key={food.id}
                  food={food}
                  quantity={quantities[food.id] ?? 0}
                  favorite={favorites.includes(food.id)}
                  onAdd={() => updateQuantity(food.id, 1)}
                  onFavorite={() => toggleFavorite(food.id)}
                />
              ))
            ) : (
              <EmptyState
                icon="search-outline"
                title={showFavoritesOnly ? 'No saved favorites' : 'No bites found'}
                subtitle={showFavoritesOnly ? 'Tap a heart on a dish to save it here.' : 'Try a different dish or restaurant.'}
              />
            )}
            <SupportLink onPress={contactSupport} />
          </ScrollView>
        </View>
      )}

      {activeTab === 'Bag' && (
        <View style={styles.flex}>
          <ScrollView contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}>
            <PageHeader title="Your little bag" subtitle="All the good stuff, in one place." />
            {itemCount === 0 ? (
              <EmptyState
                icon="basket-outline"
                title="Room for something lovely"
                subtitle="Your next favorite meal is waiting to be added."
              >
                <Pressable onPress={() => setActiveTab('Home')} style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>Explore the menu</Text>
                  <Feather name="arrow-right" size={16} color="#fff" />
                </Pressable>
              </EmptyState>
            ) : (
              <>
                <View style={styles.bagList}>
                  {foods
                    .filter((food) => (quantities[food.id] ?? 0) > 0)
                    .map((food) => (
                      <BagRow
                        key={food.id}
                        food={food}
                        quantity={quantities[food.id] ?? 0}
                        onAdd={() => updateQuantity(food.id, 1)}
                        onRemove={() => updateQuantity(food.id, -1)}
                      />
                    ))}
                </View>
                <View style={styles.summaryCard}>
                  <View style={styles.summaryLine}>
                    <Text style={styles.summaryLabel}>Subtotal</Text>
                    <Text style={styles.summaryValue}>{formatPrice(subtotal)}</Text>
                  </View>
                  <View style={styles.summaryLine}>
                    <Text style={styles.summaryLabel}>Delivery</Text>
                    <Text style={styles.summaryValue}>{formatPrice(deliveryFee)}</Text>
                  </View>
                  <View style={styles.summaryDivider} />
                  <View style={styles.summaryLine}>
                    <Text style={styles.totalLabel}>Total</Text>
                    <Text style={styles.totalValue}>{formatPrice(total)}</Text>
                  </View>
                </View>
                <Pressable onPress={placeOrder} style={styles.checkoutButton}>
                  <Text style={styles.checkoutButtonText}>Continue to checkout</Text>
                  <Text style={styles.checkoutButtonPrice}>{formatPrice(total)}</Text>
                </Pressable>
                <Text style={styles.secureNote}>
                  <Ionicons name="lock-closed" size={12} color={colors.muted} /> Secure checkout ·
                  Payment on delivery
                </Text>
              </>
            )}
          </ScrollView>
        </View>
      )}

      {activeTab === 'Orders' && (
        <View style={styles.flex}>
          <ScrollView contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}>
            <PageHeader title="Your orders" subtitle="The best part of your day, on its way." />
            <View style={styles.orderCard}>
              <View style={styles.orderTop}>
                <View style={styles.orderIcon}>
                  <Ionicons name={activeOrder ? 'bicycle' : 'restaurant-outline'} size={21} color={colors.coral} />
                </View>
                <View style={styles.orderCopy}>
                  <Text style={styles.orderTitle}>
                    {activeOrder ? 'Your order is cooking' : itemCount > 0 ? 'Your bag is ready' : 'No active orders'}
                  </Text>
                  <Text style={styles.orderText}>
                    {activeOrder
                      ? `${activeOrder.count} items · ${formatPrice(activeOrder.total)} · ETA ${activeOrder.eta}`
                      : itemCount > 0
                        ? `${itemCount} delicious ${itemCount === 1 ? 'item' : 'items'} in your bag`
                        : 'Your next favorite meal is just a tap away.'}
                  </Text>
                </View>
              </View>
              {activeOrder && (
                <>
                  <View style={styles.orderProgress}>
                    <View style={styles.progressLine} />
                    <View style={styles.progressStep}>
                      <View style={styles.progressDotActive} />
                      <Text style={styles.progressText}>Kitchen</Text>
                    </View>
                    <View style={styles.progressStep}>
                      <View style={styles.progressDot} />
                      <Text style={styles.progressTextMuted}>On the way</Text>
                    </View>
                    <View style={styles.progressStep}>
                      <View style={styles.progressDot} />
                      <Text style={styles.progressTextMuted}>At your door</Text>
                    </View>
                  </View>
                  <View style={styles.demoRiderCard}>
                    <View style={styles.orderIcon}>
                      <Ionicons name="bicycle" size={20} color={colors.coral} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.historyName}>Delivery partner · {activeOrder.riderName}</Text>
                      <Text style={styles.historyMeta}>Demo ID {activeOrder.demoId} · ETA {activeOrder.eta}</Text>
                      <Text style={styles.demoNote}>Sample tracking only · no rider is dispatched</Text>
                    </View>
                  </View>
                </>
              )}
              {itemCount > 0 && (
                <Pressable onPress={() => setActiveTab('Bag')} style={styles.trackButton}>
                  <Text style={styles.trackButtonText}>Review your bag</Text>
                  <Feather name="arrow-right" size={15} color={colors.coral} />
                </Pressable>
              )}
              {itemCount === 0 && !activeOrder && (
                <Pressable
                  onPress={() => setActiveTab('Home')}
                  style={styles.trackButton}
                >
                  <Text style={styles.trackButtonText}>Explore the menu</Text>
                  <Feather name="arrow-right" size={15} color={colors.coral} />
                </Pressable>
              )}
            </View>
            <View style={styles.historyHeading}>
              <Text style={styles.sectionTitle}>A little nostalgia</Text>
              <Text style={styles.sectionSubtitle}>Your past orders will find a home here.</Text>
            </View>
            <View style={styles.historyCard}>
              <View style={styles.historyEmoji}>
                <Text style={{ fontSize: 24 }}>🍝</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.historyName}>{foods[0].name}</Text>
                <Text style={styles.historyMeta}>{foods[0].restaurant} · Sample menu</Text>
              </View>
              <Pressable onPress={() => updateQuantity(foods[0].id, 1)} style={styles.reorderButton}>
                <Text style={styles.reorderText}>+ Reorder</Text>
              </Pressable>
            </View>
            <SupportLink onPress={contactSupport} />
          </ScrollView>
        </View>
      )}

      {activeTab === 'Profile' && (
        <View style={styles.flex}>
          <ScrollView contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}>
            <PageHeader title="Your little corner" subtitle="The details that make it yours." />
            <View style={styles.profileCard}>
              <Pressable
                onPress={openProfileEditor}
                style={styles.profileAvatar}
                accessibilityRole="button"
                accessibilityLabel="Edit your profile photo"
              >
                {avatarDataUrl ? (
                  <Image source={{ uri: avatarDataUrl }} style={styles.profileAvatarImage} />
                ) : (
                  <LinearGradient colors={['#f8e6d9', '#fff8f1']} style={styles.profileAvatarFallback}>
                    <Ionicons name="person" size={28} color={colors.coral} />
                  </LinearGradient>
                )}
              </Pressable>
              <View style={styles.profileCopy}>
                <Text style={styles.profileName}>Welcome, {name}</Text>
                <Text style={styles.profileEmail}>{email}</Text>
              </View>
            </View>
            <Text style={styles.resultLabel}>THE LITTLE DETAILS</Text>
            <ProfileOption icon="heart" title="Your favorites" detail={`${favorites.length} saved for later`} onPress={() => {
              setActiveTab('Search');
              setQuery('');
              setShowFavoritesOnly(true);
            }} />
            <ProfileOption icon="person" title="Edit your profile" detail="Update your name and profile photo" onPress={openProfileEditor} />
            <ProfileOption icon="location" title="Delivery address" detail={address} onPress={openLocationPicker} />
            <ProfileOption icon="card" title="Payment methods" detail="Cash on delivery · demo checkout" onPress={() => Alert.alert('Payment methods', 'Cash on delivery is the only simulated option. Online payments are not connected.')} />
            <ProfileOption icon="help-circle" title="Talk to a human" detail={SUPPORT_EMAIL} onPress={contactSupport} />
            <ProfileOption icon="log-out" title="Sign out" detail="Sign back in whenever you like" onPress={signOut} />
            <View style={styles.profileFooter}>
              <Ionicons name="sparkles" size={15} color={colors.coral} />
              <Text style={styles.profileFooterText}>Good food brings us together.</Text>
            </View>
          </ScrollView>
        </View>
      )}

      <View
        style={[
          styles.navShell,
          isWideScreen && {
            left: (windowWidth - desktopNavWidth) / 2,
            right: undefined,
            width: desktopNavWidth,
          },
        ]}
      >
        <BlurView intensity={70} tint="light" style={styles.navBlur}>
          <View style={styles.navBar}>
            <NavButton icon="home" label="Home" active={activeTab === 'Home'} onPress={() => setActiveTab('Home')} />
            <NavButton icon="search" label="Search" active={activeTab === 'Search'} onPress={() => setActiveTab('Search')} />
            <NavButton
              icon="shopping-bag"
              label="Bag"
              active={activeTab === 'Bag'}
              count={itemCount}
              onPress={() => setActiveTab('Bag')}
            />
            <NavButton icon="clock" label="Orders" active={activeTab === 'Orders'} onPress={() => setActiveTab('Orders')} />
            <NavButton icon="book-open" label="Recipes" active={false} onPress={openRecipeWebsite} />
            <NavButton icon="user" label="You" active={activeTab === 'Profile'} onPress={() => setActiveTab('Profile')} />
          </View>
        </BlurView>
      </View>

      <Modal visible={locationModalVisible} animationType="slide" transparent onRequestClose={() => setLocationModalVisible(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setLocationModalVisible(false)} />
          <View style={styles.locationSheet}>
            <View style={styles.sheetHandle} />
            <Pressable onPress={() => setLocationModalVisible(false)} style={styles.closeButton} accessibilityLabel="Close location picker">
              <Ionicons name="close" size={20} color={colors.ink} />
            </Pressable>
            <Text style={styles.sheetEyebrow}>YOUR DELIVERY ADDRESS</Text>
            <Text style={styles.sheetTitle}>Where to?</Text>
            <Text style={styles.sheetSubtitle}>Change your Hyderabad neighborhood to refresh the demo restaurant list.</Text>
            <Text style={styles.inputLabel}>ADDRESS OR NEIGHBORHOOD</Text>
            <TextInput
              value={addressDraft}
              onChangeText={setAddressDraft}
              placeholder="Banjara Hills, Hyderabad"
              placeholderTextColor="#AAA39C"
              autoCapitalize="words"
              returnKeyType="done"
              style={styles.authInput}
            />
            <Pressable onPress={useCurrentLocation} disabled={locationBusy} style={styles.locationDetectButton}>
              {locationBusy ? <ActivityIndicator color={colors.coral} /> : <Ionicons name="locate" size={17} color={colors.coral} />}
              <Text style={styles.locationDetectText}>Use my current location</Text>
            </Pressable>
            <Pressable onPress={saveAddress} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Save delivery address</Text>
              <Feather name="arrow-right" size={16} color="#fff" />
            </Pressable>
            <Text style={styles.authDisclaimer}>Location and restaurant availability are demo-only.</Text>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={profileModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setProfileModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.profileModalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setProfileModalVisible(false)}
            accessibilityLabel="Close profile editor"
          />
          <View style={styles.profileSheet}>
            <View style={styles.sheetHandle} />
            <Pressable
              onPress={() => setProfileModalVisible(false)}
              style={styles.closeButton}
              accessibilityLabel="Close profile editor"
            >
              <Ionicons name="close" size={20} color={colors.ink} />
            </Pressable>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.sheetEyebrow}>MAKE IT YOURS</Text>
              <Text style={styles.sheetTitle}>Your profile</Text>
              <Text style={styles.sheetSubtitle}>
                Your name, photo, and delivery address stay in sync with your recipe account.
              </Text>
              <View style={styles.profilePhotoRow}>
                {profileAvatarDraft ? (
                  <Image source={{ uri: profileAvatarDraft }} style={styles.profilePhotoPreview} />
                ) : (
                  <LinearGradient colors={['#f8e6d9', '#fff8f1']} style={styles.profilePhotoPreview}>
                    <Ionicons name="person" size={28} color={colors.coral} />
                  </LinearGradient>
                )}
                <View style={styles.profilePhotoActions}>
                  <Pressable onPress={chooseProfilePhoto} disabled={profileBusy} style={styles.profilePhotoButton}>
                    <Feather name="upload" size={15} color={colors.coral} />
                    <Text style={styles.profilePhotoButtonText}>Choose a photo</Text>
                  </Pressable>
                  {!!profileAvatarDraft && (
                    <Pressable
                      onPress={() => setProfileAvatarDraft(null)}
                      disabled={profileBusy}
                      style={styles.profilePhotoRemove}
                    >
                      <Text style={styles.profilePhotoRemoveText}>Remove photo</Text>
                    </Pressable>
                  )}
                  <Text style={styles.profilePhotoHint}>Square JPEG, PNG, or WebP · under 500 KB</Text>
                </View>
              </View>
              <Text style={styles.inputLabel}>YOUR NAME</Text>
              <TextInput
                accessibilityLabel="Profile name"
                value={profileNameDraft}
                onChangeText={setProfileNameDraft}
                placeholder="What should we call you?"
                placeholderTextColor="#AAA39C"
                autoCapitalize="words"
                maxLength={80}
                style={styles.authInput}
              />
              <Text style={[styles.inputLabel, styles.profileAddressLabel]}>DELIVERY ADDRESS</Text>
              <TextInput
                accessibilityLabel="Delivery address"
                value={profileAddressDraft}
                onChangeText={setProfileAddressDraft}
                placeholder="Neighborhood, city"
                placeholderTextColor="#AAA39C"
                autoCapitalize="words"
                maxLength={200}
                multiline
                style={styles.profileAddressInput}
              />
              {!!profileError && <Text style={styles.profileError}>{profileError}</Text>}
              <Pressable
                onPress={saveProfile}
                disabled={profileBusy}
                style={[styles.primaryButton, profileBusy && styles.profileSaveDisabled]}
              >
                {profileBusy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Text style={styles.primaryButtonText}>Save profile</Text>
                    <Feather name="check" size={16} color="#fff" />
                  </>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View style={styles.pageHeader}>
      <Text style={styles.pageTitle}>{title}</Text>
      <Text style={styles.pageSubtitle}>{subtitle}</Text>
    </View>
  );
}

function FoodCard({
  food,
  quantity,
  favorite,
  cardWidth,
  onAdd,
  onFavorite,
}: {
  food: Food;
  quantity: number;
  favorite: boolean;
  cardWidth?: number;
  onAdd: () => void;
  onFavorite: () => void;
}) {
  return (
    <View style={[styles.foodCard, cardWidth !== undefined && { width: cardWidth }]}>
      <View style={styles.foodImageWrap}>
        <Image source={{ uri: food.image }} style={styles.foodImage} />
        <View style={styles.foodTag}>
          <Text style={styles.foodTagText}>{food.tag}</Text>
        </View>
        <Pressable
          onPress={onFavorite}
          style={styles.favoriteButton}
          accessibilityLabel={favorite ? 'Remove from favorites' : 'Add to favorites'}
        >
          <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={18} color={favorite ? colors.coral : colors.ink} />
        </Pressable>
      </View>
      <View style={styles.foodCardInfo}>
        <View style={styles.foodNameRow}>
          <Text numberOfLines={1} style={styles.foodName}>{food.name}</Text>
          <View style={styles.rating}>
            <Ionicons name="star" size={12} color="#D68A49" />
            <Text style={styles.ratingText}>{food.rating}</Text>
          </View>
        </View>
        <Text style={styles.foodRestaurant}>{food.restaurant} · {food.time}</Text>
        <View style={styles.foodBottom}>
          <Text style={styles.foodPrice}>{formatPrice(food.price)}</Text>
          <AddButton quantity={quantity} onAdd={onAdd} />
        </View>
      </View>
    </View>
  );
}

function FoodRow({
  food,
  quantity,
  favorite,
  onAdd,
  onFavorite,
}: {
  food: Food;
  quantity: number;
  favorite: boolean;
  onAdd: () => void;
  onFavorite: () => void;
}) {
  return (
    <View style={styles.foodRow}>
      <Image source={{ uri: food.image }} style={styles.foodRowImage} />
      <View style={styles.foodRowCopy}>
        <View style={styles.foodRowTitleLine}>
          <Text numberOfLines={1} style={styles.foodName}>{food.name}</Text>
          <Pressable onPress={onFavorite} style={styles.rowHeart}>
            <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={17} color={favorite ? colors.coral : colors.muted} />
          </Pressable>
        </View>
        <Text style={styles.foodRestaurant}>{food.restaurant} · {food.time}</Text>
        <View style={styles.foodRowBottom}>
          <Text style={styles.foodPrice}>{formatPrice(food.price)}</Text>
          <AddButton quantity={quantity} onAdd={onAdd} />
        </View>
      </View>
    </View>
  );
}

function AddButton({ quantity, onAdd }: { quantity: number; onAdd: () => void }) {
  return (
    <Pressable onPress={onAdd} style={styles.addButton} accessibilityLabel="Add item to bag">
      {quantity > 0 ? (
        <Text style={styles.addButtonCount}>{quantity} in bag</Text>
      ) : (
        <Ionicons name="add" size={19} color="#fff" />
      )}
    </Pressable>
  );
}

function BagRow({
  food,
  quantity,
  onAdd,
  onRemove,
}: {
  food: Food;
  quantity: number;
  onAdd: () => void;
  onRemove: () => void;
}) {
  return (
    <View style={styles.bagRow}>
      <Image source={{ uri: food.image }} style={styles.bagImage} />
      <View style={styles.bagCopy}>
        <Text style={styles.foodName}>{food.name}</Text>
        <Text style={styles.foodRestaurant}>{food.restaurant}</Text>
        <Text style={styles.foodPrice}>{formatPrice(food.price * quantity)}</Text>
      </View>
      <View style={styles.quantityControl}>
        <Pressable onPress={onRemove} style={styles.quantityButton} accessibilityLabel="Remove one">
          <Feather name="minus" size={14} color={colors.ink} />
        </Pressable>
        <Text style={styles.quantityText}>{quantity}</Text>
        <Pressable onPress={onAdd} style={styles.quantityButton} accessibilityLabel="Add one">
          <Feather name="plus" size={14} color={colors.ink} />
        </Pressable>
      </View>
    </View>
  );
}

function NavButton({
  icon,
  label,
  active,
  count,
  onPress,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  active: boolean;
  count?: number;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.navItem} accessibilityRole="tab" accessibilityState={{ selected: active }}>
      <View style={[styles.navIconWrap, active && styles.navIconActive]}>
        <Feather name={icon} size={19} color={active ? colors.coral : '#8B8884'} />
        {!!count && count > 0 && (
          <View style={styles.navBadge}>
            <Text style={styles.navBadgeText}>{count}</Text>
          </View>
        )}
      </View>
      <Text style={[styles.navLabel, active && styles.navLabelActive]}>{label}</Text>
    </Pressable>
  );
}

function EmptyState({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.emptyState}>
      <LinearGradient colors={['#fff0e4', '#fffaf5']} style={styles.emptyIcon}>
        <Ionicons name={icon} size={28} color={colors.coral} />
      </LinearGradient>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptySubtitle}>{subtitle}</Text>
      {children}
    </View>
  );
}

function SupportLink({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.supportLink}>
      <View style={styles.supportIcon}>
        <Feather name="message-circle" size={17} color={colors.coral} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.supportTitle}>Need a hand?</Text>
        <Text style={styles.supportEmail}>{SUPPORT_EMAIL}</Text>
      </View>
      <Feather name="arrow-up-right" size={16} color={colors.muted} />
    </Pressable>
  );
}

function ProfileOption({
  icon,
  title,
  detail,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.profileOption}>
      <View style={styles.profileOptionIcon}>
        <Ionicons name={icon} size={18} color={colors.coral} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.profileOptionTitle}>{title}</Text>
        <Text numberOfLines={1} style={styles.profileOptionDetail}>{detail}</Text>
      </View>
      <Feather name="chevron-right" size={18} color={colors.muted} />
    </Pressable>
  );
}

const colors = {
  ink: '#292724',
  muted: '#8E8983',
  coral: '#DA7658',
  paper: '#F8F6F2',
  white: '#FFFFFF',
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  flex: {
    flex: 1,
  },
  homeContent: {
    width: '100%',
    maxWidth: 1160,
    alignSelf: 'center',
    paddingTop: 10,
    paddingBottom: 140,
  },
  wideHomeContent: {
    paddingTop: 24,
    paddingBottom: 124,
  },
  header: {
    paddingHorizontal: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  locationRow: {
    marginTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  locationText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  avatarButton: {
    position: 'relative',
  },
  avatar: {
    width: 43,
    height: 43,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  avatarText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  onlineDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#6DAA80',
    borderWidth: 2,
    borderColor: colors.paper,
  },
  brandLine: {
    marginHorizontal: 23,
    marginTop: 17,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  brand: {
    color: colors.ink,
    fontSize: 31,
    fontWeight: '800',
    letterSpacing: -1.6,
  },
  brandSparkle: {
    marginLeft: 3,
    marginTop: -13,
  },
  brandSubtitle: {
    marginLeft: 10,
    color: colors.muted,
    fontSize: 12,
    letterSpacing: 0.1,
  },
  signupNotice: {
    marginHorizontal: 20,
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: '#F8EEE7',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  signupNoticeCopy: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  signupNoticeText: {
    flex: 1,
    color: colors.ink,
    fontSize: 12,
    lineHeight: 17,
  },
  heroWrap: {
    height: 285,
    marginHorizontal: 16,
    borderRadius: 27,
    shadowColor: '#51372C',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 8,
  },
  wideHeroWrap: {
    height: 350,
    marginHorizontal: 24,
  },
  heroImage: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: 27,
  },
  heroImageStyle: {
    borderRadius: 27,
  },
  heroShade: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 21,
    borderRadius: 27,
  },
  heroCopy: {
    width: '76%',
  },
  heroPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.20)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  heroPillText: {
    color: '#FFF8EF',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.15,
  },
  heroTitle: {
    marginTop: 11,
    color: '#fff',
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -1.1,
    fontWeight: '800',
  },
  heroCaption: {
    marginTop: 6,
    color: 'rgba(255,255,255,0.82)',
    fontSize: 12,
  },
  heroButton: {
    marginTop: 13,
    alignSelf: 'flex-start',
    minHeight: 39,
    paddingHorizontal: 13,
    borderRadius: 14,
    backgroundColor: '#FFF8EF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  heroButtonText: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  deliveryFloat: {
    position: 'absolute',
    right: 12,
    top: 16,
  },
  deliveryGlass: {
    overflow: 'hidden',
    borderRadius: 18,
    padding: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.34)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  deliveryIcon: {
    width: 30,
    height: 30,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.77)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deliveryTime: {
    color: colors.ink,
    fontSize: 10,
    fontWeight: '700',
  },
  deliveryLabel: {
    marginTop: 2,
    color: '#5E5A54',
    fontSize: 9,
  },
  sectionHeading: {
    marginTop: 26,
    marginHorizontal: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  sectionSubtitle: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 11,
  },
  roundAction: {
    width: 37,
    height: 37,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(226,220,212,0.65)',
  },
  categories: {
    paddingHorizontal: 19,
    paddingTop: 14,
    gap: 9,
  },
  categoryChip: {
    height: 43,
    paddingHorizontal: 13,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.7)',
    borderWidth: 1,
    borderColor: '#EEEAE3',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  categoryChipSelected: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  categoryEmoji: {
    fontSize: 15,
  },
  categoryText: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '600',
  },
  categoryTextSelected: {
    color: '#fff',
  },
  foodHeading: {
    marginTop: 26,
  },
  seeAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  seeAllText: {
    color: colors.coral,
    fontSize: 11,
    fontWeight: '700',
  },
  foodRail: {
    paddingHorizontal: 16,
    paddingTop: 13,
    paddingBottom: 3,
    gap: 12,
  },
  foodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  foodCard: {
    width: 226,
    overflow: 'hidden',
    borderRadius: 21,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
    shadowColor: '#48382A',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  foodImageWrap: {
    height: 142,
    position: 'relative',
  },
  foodImage: {
    width: '100%',
    height: '100%',
    backgroundColor: '#E8E2DA',
  },
  foodTag: {
    position: 'absolute',
    left: 10,
    top: 10,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  foodTagText: {
    color: colors.ink,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.75,
  },
  favoriteButton: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 32,
    height: 32,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  foodCardInfo: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
  },
  foodNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  foodName: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  ratingText: {
    color: colors.ink,
    fontSize: 10,
    fontWeight: '700',
  },
  foodRestaurant: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 10,
  },
  foodBottom: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  foodPrice: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '800',
  },
  addButton: {
    minWidth: 31,
    height: 29,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonCount: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
  },
  emptyHint: {
    marginHorizontal: 22,
    marginTop: 18,
    color: colors.muted,
    fontSize: 12,
  },
  restaurantBanner: {
    marginHorizontal: 17,
    marginTop: 24,
    padding: 10,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  recipeHomeBanner: {
    marginHorizontal: 17,
    marginTop: 11,
    padding: 12,
    borderRadius: 19,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  recipeHomeIcon: {
    width: 43,
    height: 43,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recipeHomeCopy: {
    flex: 1,
  },
  recipeHomeEyebrow: {
    color: colors.coral,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  recipeHomeTitle: {
    marginTop: 3,
    color: colors.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  recipeHomeSubtitle: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 9,
  },
  restaurantImage: {
    width: 58,
    height: 58,
    borderRadius: 15,
    backgroundColor: '#E8E2DA',
  },
  restaurantCopy: {
    flex: 1,
  },
  restaurantEyebrow: {
    color: colors.coral,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
  },
  restaurantName: {
    marginTop: 3,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  restaurantMeta: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  restaurantMetaText: {
    color: colors.muted,
    fontSize: 9,
  },
  metaDot: {
    color: '#C8C0B7',
  },
  footerNote: {
    marginTop: 19,
    textAlign: 'center',
    color: '#AAA39C',
    fontSize: 10,
  },
  pageContent: {
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    paddingHorizontal: 21,
    paddingTop: 23,
    paddingBottom: 145,
  },
  pageHeader: {
    marginBottom: 22,
  },
  pageTitle: {
    color: colors.ink,
    fontSize: 29,
    fontWeight: '800',
    letterSpacing: -1,
  },
  pageSubtitle: {
    marginTop: 6,
    color: colors.muted,
    fontSize: 12,
  },
  searchBox: {
    height: 53,
    paddingHorizontal: 15,
    borderRadius: 17,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    color: colors.ink,
    fontSize: 12,
  },
  resultLabel: {
    marginTop: 24,
    marginBottom: 12,
    color: colors.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.45,
  },
  foodRow: {
    marginBottom: 11,
    padding: 9,
    borderRadius: 19,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  foodRowImage: {
    width: 89,
    height: 93,
    borderRadius: 14,
    backgroundColor: '#E8E2DA',
  },
  foodRowCopy: {
    flex: 1,
  },
  foodRowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowHeart: {
    padding: 2,
  },
  foodRowBottom: {
    marginTop: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 25,
    paddingTop: 42,
    paddingBottom: 35,
  },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    marginTop: 17,
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  emptySubtitle: {
    marginTop: 6,
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  primaryButton: {
    minHeight: 50,
    marginTop: 21,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: colors.ink,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  bagList: {
    padding: 10,
    borderRadius: 21,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
  },
  bagRow: {
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bagImage: {
    width: 66,
    height: 66,
    borderRadius: 15,
    backgroundColor: '#E8E2DA',
  },
  bagCopy: {
    flex: 1,
    gap: 3,
  },
  quantityControl: {
    paddingHorizontal: 5,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: colors.paper,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  quantityButton: {
    width: 25,
    height: 25,
    borderRadius: 9,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityText: {
    minWidth: 10,
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  summaryCard: {
    marginTop: 17,
    padding: 17,
    borderRadius: 19,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
  },
  summaryLine: {
    marginVertical: 5,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    color: colors.muted,
    fontSize: 12,
  },
  summaryValue: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  summaryDivider: {
    height: 1,
    marginVertical: 10,
    backgroundColor: '#F0ECE6',
  },
  totalLabel: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  totalValue: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  checkoutButton: {
    minHeight: 55,
    marginTop: 17,
    paddingHorizontal: 17,
    borderRadius: 17,
    backgroundColor: colors.ink,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  checkoutButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  checkoutButtonPrice: {
    color: '#FFE0C8',
    fontSize: 13,
    fontWeight: '700',
  },
  secureNote: {
    marginTop: 12,
    color: colors.muted,
    fontSize: 10,
    textAlign: 'center',
  },
  orderCard: {
    padding: 17,
    borderRadius: 22,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
  },
  orderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  orderIcon: {
    width: 43,
    height: 43,
    borderRadius: 15,
    backgroundColor: '#FFF0E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderCopy: {
    flex: 1,
  },
  orderTitle: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  orderText: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 10,
  },
  orderProgress: {
    marginTop: 28,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressLine: {
    position: 'absolute',
    left: 10,
    right: 12,
    top: 5,
    height: 2,
    backgroundColor: '#EFEAE4',
  },
  progressStep: {
    alignItems: 'center',
    gap: 7,
  },
  progressDotActive: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 3,
    borderColor: '#F8DED1',
    backgroundColor: colors.coral,
  },
  progressDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#EAE5DF',
  },
  progressText: {
    color: colors.ink,
    fontSize: 9,
    fontWeight: '700',
  },
  progressTextMuted: {
    color: colors.muted,
    fontSize: 9,
  },
  trackButton: {
    marginTop: 19,
    paddingTop: 13,
    borderTopWidth: 1,
    borderTopColor: '#F1ECE6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  trackButtonText: {
    color: colors.coral,
    fontSize: 11,
    fontWeight: '700',
  },
  historyHeading: {
    marginTop: 28,
    marginBottom: 12,
  },
  historyCard: {
    padding: 11,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  historyEmoji: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: '#FFF0E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyName: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  historyMeta: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 9,
  },
  demoRiderCard: {
    marginTop: 15,
    padding: 11,
    borderRadius: 16,
    backgroundColor: '#FFF8F2',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  demoNote: {
    marginTop: 4,
    color: colors.coral,
    fontSize: 9,
  },
  reorderButton: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFF1E9',
  },
  reorderText: {
    color: colors.coral,
    fontSize: 9,
    fontWeight: '700',
  },
  supportLink: {
    marginTop: 21,
    padding: 13,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.76)',
    borderWidth: 1,
    borderColor: '#F0ECE6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  supportIcon: {
    width: 36,
    height: 36,
    borderRadius: 13,
    backgroundColor: '#FFF0E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportTitle: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  supportEmail: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 9,
  },
  profileCard: {
    marginBottom: 17,
    padding: 15,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#F0ECE6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  profileAvatar: {
    width: 54,
    height: 54,
    overflow: 'hidden',
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarImage: {
    width: '100%',
    height: '100%',
  },
  profileAvatarFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileCopy: {
    flex: 1,
  },
  profileName: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  profileEmail: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 10,
  },
  profileOption: {
    minHeight: 66,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEAE4',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  profileOptionIcon: {
    width: 36,
    height: 36,
    borderRadius: 13,
    backgroundColor: '#FFF0E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileOptionTitle: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  profileOptionDetail: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 9,
  },
  profileFooter: {
    marginTop: 26,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  profileFooterText: {
    color: colors.muted,
    fontSize: 10,
  },
  navShell: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: Platform.OS === 'ios' ? 8 : 12,
    height: 70,
    overflow: 'hidden',
    borderRadius: 23,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.85)',
    backgroundColor: 'rgba(255,255,255,0.75)',
    shadowColor: '#51483D',
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 12,
  },
  navBlur: {
    flex: 1,
  },
  navBar: {
    flex: 1,
    paddingHorizontal: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  navItem: {
    flex: 1,
    height: 61,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  navIconWrap: {
    position: 'relative',
    width: 34,
    height: 31,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navIconActive: {
    backgroundColor: '#FFF0E7',
  },
  navBadge: {
    position: 'absolute',
    top: -3,
    right: -5,
    minWidth: 15,
    height: 15,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#fff',
  },
  navBadgeText: {
    color: '#fff',
    fontSize: 8,
    fontWeight: '800',
  },
  navLabel: {
    color: '#8B8884',
    fontSize: 8,
    fontWeight: '500',
  },
  navLabelActive: {
    color: colors.coral,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  authBackground: {
    flex: 1,
  },
  authKeyboard: {
    flex: 1,
  },
  authScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  authCard: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    padding: 24,
    borderRadius: 30,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    backgroundColor: 'rgba(255,255,255,0.76)',
    shadowColor: '#493b30',
    shadowOffset: { width: 0, height: 15 },
    shadowOpacity: 0.1,
    shadowRadius: 28,
    elevation: 8,
  },
  authLogo: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authBrand: {
    marginTop: 14,
    color: colors.ink,
    fontSize: 35,
    fontWeight: '800',
    letterSpacing: -2,
  },
  authEyebrow: {
    marginTop: 2,
    color: colors.coral,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.7,
  },
  authTitle: {
    marginTop: 23,
    color: colors.ink,
    fontSize: 25,
    lineHeight: 31,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  authSubtitle: {
    marginTop: 7,
    marginBottom: 19,
    color: colors.muted,
    fontSize: 11,
    lineHeight: 17,
  },
  authModeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
    padding: 4,
    borderRadius: 14,
    backgroundColor: '#F1EEE9',
  },
  authModeButton: {
    flex: 1,
    minHeight: 39,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
  },
  authModeButtonSelected: {
    backgroundColor: '#fff',
    shadowColor: '#5B5147',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 2,
  },
  authModeText: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '600',
  },
  authModeTextSelected: {
    color: colors.ink,
    fontWeight: '800',
  },
  authLoading: {
    minHeight: 125,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  authLoadingText: {
    color: colors.muted,
    fontSize: 10,
  },
  authError: {
    marginTop: 10,
    color: '#A44132',
    fontSize: 10,
    lineHeight: 15,
  },
  authNotice: {
    marginTop: 10,
    color: '#35704D',
    fontSize: 10,
    lineHeight: 15,
  },
  authSubmit: {
    minHeight: 49,
    marginTop: 18,
    paddingHorizontal: 16,
    borderRadius: 15,
    backgroundColor: colors.ink,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  authSubmitDisabled: {
    opacity: 0.65,
  },
  authSubmitText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  forgotPasswordButton: {
    minHeight: 36,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  forgotPasswordText: {
    color: colors.coral,
    fontSize: 10,
    fontWeight: '700',
  },
  googleDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    marginBottom: 10,
  },
  googleDividerLine: {
    height: 1,
    flex: 1,
    backgroundColor: '#E5E0D9',
  },
  googleDividerText: {
    color: colors.muted,
    fontSize: 10,
  },
  googleSignInButton: {
    width: '100%',
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationSheet: {
    paddingHorizontal: 23,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    borderTopLeftRadius: 29,
    borderTopRightRadius: 29,
    backgroundColor: colors.paper,
  },
  profileModalOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  profileSheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '90%',
    overflow: 'hidden',
    paddingHorizontal: 23,
    paddingTop: 16,
    paddingBottom: 22,
    borderRadius: 28,
    backgroundColor: colors.paper,
  },
  profilePhotoRow: {
    marginBottom: 21,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  profilePhotoPreview: {
    width: 76,
    height: 76,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profilePhotoActions: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 7,
  },
  profilePhotoButton: {
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: 13,
    backgroundColor: '#FFF0E6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  profilePhotoButtonText: {
    color: colors.coral,
    fontSize: 11,
    fontWeight: '700',
  },
  profilePhotoRemove: {
    minHeight: 28,
    justifyContent: 'center',
  },
  profilePhotoRemoveText: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '600',
  },
  profilePhotoHint: {
    color: colors.muted,
    fontSize: 9,
  },
  profileAddressLabel: {
    marginTop: 16,
  },
  profileAddressInput: {
    minHeight: 76,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAE4DC',
    backgroundColor: '#fff',
    color: colors.ink,
    fontSize: 12,
    textAlignVertical: 'top',
  },
  profileError: {
    marginTop: 10,
    color: '#A44132',
    fontSize: 10,
    lineHeight: 15,
  },
  profileSaveDisabled: {
    opacity: 0.65,
  },
  locationDetectButton: {
    minHeight: 46,
    marginTop: 13,
    marginBottom: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAE4DC',
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  locationDetectText: {
    color: colors.coral,
    fontSize: 11,
    fontWeight: '700',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(32,29,25,0.42)',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    marginBottom: 20,
    borderRadius: 2,
    backgroundColor: '#D9D3CC',
  },
  closeButton: {
    position: 'absolute',
    top: 15,
    right: 19,
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetEyebrow: {
    color: colors.coral,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  sheetTitle: {
    marginTop: 7,
    color: colors.ink,
    fontSize: 30,
    letterSpacing: -1,
    fontWeight: '800',
  },
  sheetSubtitle: {
    marginTop: 5,
    marginBottom: 23,
    color: colors.muted,
    fontSize: 11,
  },
  inputLabel: {
    marginBottom: 7,
    color: colors.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  authInput: {
    height: 49,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAE4DC',
    backgroundColor: '#fff',
    color: colors.ink,
    fontSize: 12,
  },
  passwordLabel: {
    marginTop: 15,
  },
  authDisclaimer: {
    marginTop: 14,
    color: colors.muted,
    fontSize: 9,
    textAlign: 'center',
  },
});
