import { useState, useEffect, useCallback, useRef } from 'react'
import type {
  JSAPILoaderOptions,
  JSAPILoaderResult,
  GopayMiniappOptions,
  GoPayMiniappResult,
  GopaySuccessResponse,
  GopayErrorResponse,
  GopayResponse,
  GetAuthCodeData,
  GetLocationData,
  GetSystemInfoData,
  GetWifiInfoData,
  GetRootedDeviceInfoData,
  GetBankAccountTokenData,
  LaunchPaymentData,
  LaunchDeeplinkSuccessResponse,
  LaunchUriSuccessResponse,
  StartAccelerometerSuccessResponse,
  StopAccelerometerSuccessResponse,
  StartCompassSuccessResponse,
  StopCompassSuccessResponse,
  VibrateSuccessResponse,
  GetLocaleSuccessResponse
} from './types'

/**
 * GoPay SDK Configuration
 */
const GOPAY_SDK_URL = 'https://gwk.gopayapi.com/sdk/stable/gp-container.min.js'

/**
 * Hook for loading external JavaScript SDK
 * 
 * @param {JSAPILoaderOptions} options - Configuration options
 * @returns {JSAPILoaderResult} Loading state and error information
 * 
 * @example
 * const { isLoaded, isLoading, error } = useJSAPILoader({ 
 *   onLoad: () => console.log('Loaded!') 
 * })
 */
export const useJSAPILoader = (options: JSAPILoaderOptions = {}): JSAPILoaderResult => {
  const {
    onLoad = null,
    onError = null,
    skipIfExists = null,
    async = true,
    defer = false
  } = options

  const [isLoaded, setIsLoaded] = useState<boolean>(false)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  const scriptRef = useRef<HTMLScriptElement | null>(null)
  const loadedRef = useRef<boolean>(false)

  const onLoadRef = useRef(onLoad)
  const onErrorRef = useRef(onError)
  const skipIfExistsRef = useRef(skipIfExists)

  // Callbacks live in refs so they are not part of the loader effect's
  // dependencies. Callers commonly pass inline closures, whose identity changes
  // on every render; depending on them would re-run the effect, and its cleanup
  // removes the script tag it appended. The SDK would then be torn down and
  // re-appended on every render until it finished loading.
  useEffect(() => {
    onLoadRef.current = onLoad
    onErrorRef.current = onError
    skipIfExistsRef.current = skipIfExists
  }, [onLoad, onError, skipIfExists])

  useEffect(() => {
    if (loadedRef.current) return

    const skipIfExistsFn = skipIfExistsRef.current
    if (skipIfExistsFn && skipIfExistsFn()) {
      loadedRef.current = true
      setIsLoaded(true)
      onLoadRef.current?.()
      return
    }

    const existingScript = document.querySelector(`script[src="${GOPAY_SDK_URL}"]`)
    if (existingScript) {
      if (existingScript.hasAttribute('data-loaded')) {
        loadedRef.current = true
        setIsLoaded(true)
        onLoadRef.current?.()
        return
      }

      // The listener is attached to a script this hook does not own, so it
      // outlives the effect unless it is removed explicitly: without the
      // cleanup below it would leak on unmount, and a dependency change would
      // stack a second listener on the same element.
      const handleExistingScriptLoad = () => {
        loadedRef.current = true
        setIsLoaded(true)
        onLoadRef.current?.()
      }

      existingScript.addEventListener('load', handleExistingScriptLoad)

      return () => {
        existingScript.removeEventListener('load', handleExistingScriptLoad)
      }
    }

    setIsLoading(true)

    const script = document.createElement('script')
    script.src = GOPAY_SDK_URL
    script.async = async
    script.defer = defer

    script.onload = () => {
      script.setAttribute('data-loaded', 'true')
      loadedRef.current = true
      setIsLoaded(true)
      setIsLoading(false)
      onLoadRef.current?.()
    }

    script.onerror = (err) => {
      const errorMsg = `Failed to load script: ${GOPAY_SDK_URL}`
      setError(errorMsg)
      setIsLoading(false)
      onErrorRef.current?.(err)
      console.error(errorMsg, err)
    }

    scriptRef.current = script
    document.head.appendChild(script)

    return () => {
      if (scriptRef.current && scriptRef.current.parentNode) {
        scriptRef.current.parentNode.removeChild(scriptRef.current)
      }
    }
  }, [async, defer])

  return {
    isLoaded,
    isLoading,
    error
  }
}



/**
 * Custom React Hook for GoPay Bridge SDK
 * Automatically loads the GoPay SDK and provides a clean interface
 * 
 * @param {GopayMiniappOptions} options - Configuration options
 * @returns {GoPayMiniappResult} GoPay SDK interface
 * 
 * @example
 * const { call, isReady, getAuthCode } = useMiniapp()
 * 
 * const handleAuth = async () => {
 *   const result = await getAuthCode()
 *   console.log(result)
 * }
 */
export const useMiniapp = (options: GopayMiniappOptions = {}): GoPayMiniappResult => {
  const {
    onReady = null,
    onError = null,
    defaultTimeout = 300000
  } = options

  const [isReady, setIsReady] = useState<boolean>(false)
  const readyRef = useRef<boolean>(false)

  const { isLoading, error } = useJSAPILoader({
      skipIfExists: () => {
        // Container already available
        if (typeof window.gpContainer !== 'undefined') {
          return true
        }
        
        // Script already in DOM (externally loaded)
        // useJSAPILoader will attach a load listener to properly wait for it
        const existingScript = document.querySelector(`script[src="${GOPAY_SDK_URL}"]`)
        return existingScript !== null
      },
      onLoad: () => {
        // Script loaded, but verify that window.gpContainer is actually available
        // Most SDKs initialize synchronously during script execution, but some may do so
        // asynchronously. We poll until the container is available.
        if (readyRef.current) return

        const markReady = () => {
          if (!readyRef.current) {
            readyRef.current = true
            setIsReady(true)
            onReady?.()
          }
        }

        // Check immediately - SDK likely initialized synchronously
        if (typeof window.gpContainer !== 'undefined') {
          markReady()
          return
        }

        // Poll until gpContainer is available
        // Use short interval to detect readiness quickly
        const pollInterval = 10
        const poll = () => {
          if (typeof window.gpContainer !== 'undefined') {
            markReady()
            return
          }

          // Continue polling - SDK will eventually initialize
          setTimeout(poll, pollInterval)
        }

        setTimeout(poll, pollInterval)
      },
      onError: (err: Event | string) => {
        onError?.(err)
      }
  })

  /**
   * Call a GoPay bridge method (Promise-based)
   */
  const call = useCallback(<T = unknown>(
    className: string,
    methodName: string,
    params: Record<string, unknown> = {},
    timeout: number = defaultTimeout
  ): Promise<GopaySuccessResponse<T>> => {
    return new Promise((resolve, reject) => {
      if (!window.gpContainer) {
        const error: GopayErrorResponse = {
          success: false,
          error_code: 'SDK_NOT_LOADED',
          error_type: 'JS_BRIDGE_ERROR',
          error_message: 'GoPay SDK is not loaded yet',
          ret: 'GP_EXCEPTION'
        }
        reject(error)
        return
      }

      try {
        window.gpContainer.call(
          className,
          methodName,
          params,
          (response: unknown) => {
            const gopayResponse = response as GopayResponse<T>
            if (gopayResponse.success) {
              resolve(gopayResponse as GopaySuccessResponse<T>)
            } else {
              reject(gopayResponse as GopayErrorResponse)
            }
          },
          (error: unknown) => {
            const gopayError = error as GopayErrorResponse
            reject(gopayError)
          },
          timeout
        )
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error occurred'
        reject({
          success: false,
          error_code: 'CALL_EXCEPTION',
          error_type: 'JS_BRIDGE_ERROR',
          error_message: errorMessage,
          ret: 'GP_EXCEPTION'
        } as GopayErrorResponse)
      }
    })
  }, [defaultTimeout])

  /**
   * Call a GoPay bridge method (Callback-based)
   */
  const callWithCallbacks = useCallback((
    className: string,
    methodName: string,
    params: Record<string, unknown> = {},
    successCallback: (response: GopaySuccessResponse) => void,
    failureCallback: (error: GopayErrorResponse) => void,
    timeout: number = defaultTimeout
  ) => {
    if (!window.gpContainer) {
      const error: GopayErrorResponse = {
        success: false,
        error_code: 'SDK_NOT_LOADED',
        error_type: 'JS_BRIDGE_ERROR',
        error_message: 'GoPay SDK is not loaded yet',
        ret: 'GP_EXCEPTION'
      }
      failureCallback?.(error)
      return
    }

    try {
      window.gpContainer.call(
        className,
        methodName,
        params,
        (response: unknown) => {
          const gopayResponse = response as GopayResponse
          if (gopayResponse.success) {
            successCallback(gopayResponse as GopaySuccessResponse)
          } else {
            failureCallback(gopayResponse as GopayErrorResponse)
          }
        },
        (error: unknown) => {
          failureCallback(error as GopayErrorResponse)
        },
        timeout
      )
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error occurred'
      failureCallback({
        success: false,
        error_code: 'CALL_EXCEPTION',
        error_type: 'JS_BRIDGE_ERROR',
        error_message: errorMessage,
        ret: 'GP_EXCEPTION'
      })
    }
  }, [defaultTimeout])

  /**
   * Helper methods for common operations
   */
  const helpers = {
    /**
     * Get authentication code
     */
    getAuthCode: useCallback((params = {}) => {
      return call<GetAuthCodeData>('GPMiniAppAuth', 'getAuthCode', params)
    }, [call]),

    /**
     * Launch deeplink
     */
    launchDeeplink: useCallback((deeplink: string) => {
      return call('GPNavigator', 'launchDeeplink', { deeplink }) as Promise<LaunchDeeplinkSuccessResponse>
    }, [call]),

    /**
     * Launch URI
     */
    launchUri: useCallback((uri: string) => {
      return call('GPNavigator', 'launchUri', { uri }) as Promise<LaunchUriSuccessResponse>
    }, [call]),

    /**
     * Launch payment
     */
    launchPayment: useCallback((deeplink: string) => {
      return call<LaunchPaymentData>('GP', 'launchPayment', { deeplink })
    }, [call]),

    /**
     * Get location
     */
    getLocation: useCallback((params = {}) => {
      return call<GetLocationData>('GPLocation', 'getLocation', params)
    }, [call]),

    /**
     * Get system info
     */
    getSystemInfo: useCallback((params = {}) => {
      return call<GetSystemInfoData>('GPSystem', 'getSystemInfo', params)
    }, [call]),

    /**
     * Get WiFi info
     */
    getWifiInfo: useCallback((params = {}) => {
      return call<GetWifiInfoData>('GPSystem', 'getWifiInfo', params)
    }, [call]),

    /**
     * Check if device is rooted
     */
    getRootedDeviceInfo: useCallback((params = {}) => {
      return call<GetRootedDeviceInfoData>('GPSystem', 'getRootedDeviceInfo', params)
    }, [call]),

    /**
     * Get bank account token
     */
    getBankAccountToken: useCallback((params = {}) => {
      return call<GetBankAccountTokenData>('GP', 'getBankAccountToken', params)
    }, [call]),

    /**
     * Start accelerometer
     */
    startAccelerometer: useCallback((params = {}) => {
      return call('GPMotion', 'startAccelerometer', params) as Promise<StartAccelerometerSuccessResponse>
    }, [call]),

    /**
     * Stop accelerometer
     */
    stopAccelerometer: useCallback((params = {}) => {
      return call('GPMotion', 'stopAccelerometer', params) as Promise<StopAccelerometerSuccessResponse>
    }, [call]),

    /**
     * Start compass
     */
    startCompass: useCallback((params = {}) => {
      return call('GPMotion', 'startCompass', params) as Promise<StartCompassSuccessResponse>
    }, [call]),

    /**
     * Stop compass
     */
    stopCompass: useCallback((params = {}) => {
      return call('GPMotion', 'stopCompass', params) as Promise<StopCompassSuccessResponse>
    }, [call]),

    /**
     * Vibrate device
     */
    vibrate: useCallback((params = {}) => {
      return call('GPMotion', 'vibrate', params) as Promise<VibrateSuccessResponse>
    }, [call]),

    /**
     * Get locale/language
     */
    getLocale: useCallback((params = {}) => {
      return call('GPBase', 'getLocale', params) as Promise<GetLocaleSuccessResponse>
    }, [call])
  }

  return {
    isReady,
    isLoading,
    error,
    call,
    callWithCallbacks,
    ...helpers
  }
}

export default useMiniapp
export * from './types'
