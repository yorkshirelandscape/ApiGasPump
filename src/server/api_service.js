/*
 1. Add the OAuth2 library. Click the '+' next to Libraries in the left sidebar and enter the following id. Use whatever the latest version is.
      1B7FSrk5Zi6L1rSxxTDgDEUsPzlukDsi4KGuTMorsTQHhGBzBkMun4iDF
2a. In the left sidebar, open the Settings page (Gear icon).
2b. Check the box labeled "Show "appsscript.json" manifest file in editor".
2c. Copy the Copy link/button right below the Script ID and paste it below where indicated:
      https://script.google.com/macros/d/{YOUR_SCRIPT_ID}/usercallback
3a. Go to the following URL and register a new app just for this spreadsheet (since it has its own unique callback uri):
      https://warhorn.net/developers/apps
3b. Enter your own website for the App Info if you have one or "https://www.orgplayonline.com" if you don't.
3c. Enter the link with your Script ID from step 2c as the callback URI.
      https://script.google.com/macros/d/{YOUR_SCRIPT_ID}/usercallback
3d. Create the App, then copy the Client ID and Application Token that Warhorn gives you and paste them, respectively, between the quotation marks 
    in the two lines of code that contain the following:
      var CLIENT_ID = "{YOUR_CLIENT_ID}";
      var CLIENT_SECRET = "{YOUR_APPLICATION_TOKEN}";
 4. Just beneath that, substitute the following data as follows: 
      slug: The last part of your event's URL on Warhorn (e.g., "caydens-ascension-4724")
      start_time: The date and time that your event begins in UTC/GMT in the format "yyyy-mm-ddThh:MM:ssZ" (ISO8601)
      end_time: The same for the end time of your event.
 5. Select 'appscript.json' from the Files listed in the left sidebar and insert the following at line 2 (or merge it with any existing oauthScopes):
      "oauthScopes": [
        "https://www.googleapis.com/auth/spreadsheets.currentonly",
        "https://www.googleapis.com/auth/script.container.ui",
        "https://www.googleapis.com/auth/script.external_request",
        "https://www.googleapis.com/auth/userinfo.email"
      ],
*/

// "query( $slug: [String!]! $startDateTime: ISO8601DateTime $endDateTime: ISO8601DateTime $batchSize: Int $endCursor: String) { getSessions: eventSessions( events: $slug startsAfter: $startDateTime startsBefore: $endDateTime first: $batchSize after: $endCursor ) { pageInfo { endCursor hasNextPage } sessions: nodes { id slot { venue { name } } status name scenario { gameSystem { name } name } gmSignups { user { name } } language startsAt endsAt maxPlayers playerSignupsCount playerWaitlistEntriesCount virtualTableTops { productType connectionUrl } links { text url } signupUrl playerSignups { user { name } } } } }"

// "query( $slug: [String!]! $startDateTime: ISO8601DateTime $endDateTime: ISO8601DateTime $batchSize: Int $endCursor: String) { getSessions: eventSessions( events: $slug startsAfter: $startDateTime startsBefore: $endDateTime first: $batchSize after: $endCursor ) { pageInfo { endCursor hasNextPage } sessions: nodes { id slot { venue { name } } status name scenario { name gameSystem { name } } startsAt endsAt gmSignups { user { name } } playerSignupsCount maxPlayers playerWaitlistEntriesCount language links { text url } virtualTableTops { productType connectionUrl } playerSignups { user { name } } signupUrl } } }"

// "query ( $slug: [String!]! $startDateTime: ISO8601DateTime $endDateTime: ISO8601DateTime $batchSize: Int $endCursor: String ) { getSessions: eventSessions( events: $slug startsAfter: $startDateTime startsBefore: $endDateTime first: $batchSize after: $endCursor ) { pageInfo { endCursor hasNextPage } sessions: nodes { id slot: slot{ venue { name } } status sessionName: name systemName: scenario { gameSystem{ name } } scenarioName: scenario { name } gmName: gmSignups{ user { name } } language startsAt endsAt maxPlayers playerCount: playerSignupsCount waitlistSize: playerWaitlistEntriesCount vtt: virtualTableTops { productType } vttUrl: virtualTableTops { connectionUrl } sessionUrl: signupUrl linkName: links { text } linkUrl: links { url } players: playerSignups { user { name } } } } }"

import { Container, injectable, decorate } from "inversify";
import { Utils } from "./utils.js";


/**
 * Service class for interacting with APIs in Google Sheets via Apps Script.
 * Provides methods for constructing and executing GraphQL queries against
 * the Warhorn API and handling OAuth2 authentication flows, but can be 
 * extended to support other APIs that follow a similar OAuth2 pattern.
 * @class
 * @constructor
 * @param {string} id The identifier for the API service, defaults to "warhorn".
 * @param {?ApiPreset} [preset=ApiService.Presets.CUSTOM] The preset configuration to use, defaults to CUSTOM.
 * @param {?ApiAuthPartial} auth Optional additional properties to override the preset configuration.
 */
class ApiService {

  /** 
   * Properties required to configure an API service for OAuth2 authentication.
   * @typedef ApiAuth
   * @type {object}
   * @property {!string} clientId The OAuth2 client ID for the API service.
   * @property {!string} clientSecret The OAuth2 client secret for the API service.
   * @property {!string} authEndpoint The OAuth2 authorization endpoint for the API service.
   * @property {!string} tokenEndpoint The OAuth2 token endpoint for the API service.
   * @property {!string} grantType The OAuth2 grant type to use for obtaining access tokens.
   * @property {?(string|string[])} scopes The OAuth2 scopes required for the API service.
   */

  /**
   * Partial version of the ApiProps type where all properties are optional,
   * @interface ApiAuthPartial
   * @type {object}
   * @property {?string} clientId The OAuth2 client ID for the API service.
   * @property {?string} clientSecret The OAuth2 client secret for the API service.
   * @property {?string} authEndpoint The OAuth2 authorization endpoint for the API service.
   * @property {?string} tokenEndpoint The OAuth2 token endpoint for the API service.
   * @property {?string} grantType The OAuth2 grant type to use for obtaining access tokens.
   * @property {?(string|string[])} scopes The OAuth2 scopes required for the API service.
   */

  /**
   * Properties required to define a GraphQL query for execution against an API endpoint.
   * @typedef ApiQuery
   * @type {object}
   * @property {!string} id The identifier of the query.
   * @property {!string} apiEndpoint The API endpoint against which the query will be executed.
   * @property {!string} query The GraphQL query string to be executed.
   * @property {?object} variables The variables to be passed along with the GraphQL query.
   */

  /**
   * A preset configuration that bundles together the OAuth2 authentication 
   * settings and a set of named queries that can be executed against a
   * provided API endpoint.

   * @typedef ApiPreset
   * @type {object}
   * @property {!ApiAuth} auth The API properties required for OAuth2 authentication and endpoint configuration.
   * @property {?Object.<string, ApiQuery>} queries A map of named GraphQL queries associated with this preset.
   */

  /**
   * A frozen object representing the signature of a value to be provided.
   * 
   * @typedef ParamSignature
   * @type {object}
   * @property {!(string|string[])} type The string identifier or an array thereof representing the type signature(s).
   * @property {?boolean} [array=false] A flag indicating whether the type instance can be an array of the provided type(s).
   * @property {?boolean} [required=true] A flag indicating whether the type instance is required.
   * @property {?boolean} [nullable=false] A flag indicating whether the type instance can be null.
   * @property {?*} [default] An optional default value for the type instance if none is provided. Leave undefined for no default.
   */

  /**
   * A frozen object representing a map of parameter signatures keyed by
   * parameter name. Each entry in the map corresponds to a ParamSignature
   * describing the expected type, array status, required/nullable flags,
   * and optional default value for a given parameter.
   * @typedef ParamSignatureMap
   * @readonly
   * @enum {Object<string, ParamSignature>}
   */

  /**
   * A frozen object representing the expected parameter signatures for the OAuth2
   * authentication properties required by the API service.
   * @readonly
   * @enum {Object<string, ParamSignature>}
   */
  ApiAuth = Object.freeze({
    clientId: { type: "string" },
    clientSecret: { type: "string" },
    authEndpoint: { type: "string" },
    tokenEndpoint: { type: "string" },
    grantType: { type: "string" },
    scopes: { type: "string", array: true, required: false, nullable: true },
  })

  /**
   * A frozen object representing the expected parameter signatures for the
   * partial OAuth2 authentication properties where all fields are optional.
   * @readonly
   * @enum {Object<string, ParamSignature>}
   */
  ApiAuthPartial = Object.freeze({
    clientId: { type: "string", required: false, nullable: false },
    clientSecret: { type: "string", required: false, nullable: false },
    authEndpoint: { type: "string", required: false, nullable: false },
    tokenEndpoint: { type: "string", required: false, nullable: false },
    grantType: { type: "string", required: false, nullable: false },
    scopes: { type: "string", array: true, required: false, nullable: true },
  })

  // /**
  //  * A frozen object representing the expected parameter signatures for a
  //  * query definition that can be executed against an API endpoint using
  //  * an ApiService instance.
  //  * @readonly
  //  * @enum {Object<string, ParamSignature>}
  //  */
  // ApiQuery = Object.freeze({
  //   id: { type: "string" },
  //   apiEndpoint: { type: "string" },
  //   query: { type: "string" },
  //   variables: { type: "object", required: false, nullable: true },
  // })

  /**
   * A frozen object representing the expected parameter signatures for an
   * API preset that bundles together the ApiAuth and ApiQuery types.
   * @readonly
   * @enum {Object<string, ParamSignature>}
   */
  ApiPreset = Object.freeze({
    auth: { type: "ApiAuth" },
    queries: { type: "ApiQuery", required: false, nullable: true },
  })

  /**
   * A frozen object containing references to the type definitions used
   * throughout the ApiService class for OAuth2 configuration, query
   * definitions, and API presets.
   * @readonly
   * @static
   * @enum {Object<string, ParamSignatureMap>}
   */
  static Types = Object.freeze({  
    API_AUTH: ApiAuth,
    API_AUTH_PARTIAL: ApiAuthPartial,
    API_QUERY: ApiQuery,
    API_PRESET: ApiPreset
  })


  /**
   * A map of named API presets that can be used to initialize the service
   * with preconfigured OAuth2 and endpoint settings for known API services.
   * @readonly
   * @static
   * @enum {Object<string, ApiPreset>}
   */
  static Presets = Object.freeze({
    WARHORN: {
      auth: {
        clientId: null,
        clientSecret: null,
        authEndpoint: "https://warhorn.net/oauth/authorize",
        tokenEndpoint: "https://warhorn.net/oauth/token",
        apiEndpoint: "https://warhorn.net/api/graphql",
        scopes: ["openid", "email", "profile"],
        grantType: "authorization_code",
      },
      queries: {
        getSessions: {
          id: "getSessions",
          apiEndpoint: "https://warhorn.net/api/graphql",
          query: "query( $slug: [String!]! $startDateTime: ISO8601DateTime $endDateTime: ISO8601DateTime $batchSize: Int $endCursor: String) { getSessions: eventSessions( events: $slug startsAfter: $startDateTime startsBefore: $endDateTime first: $batchSize after: $endCursor ) { pageInfo { endCursor hasNextPage } sessions: nodes { id slot { venue { name } } } } }",
          variables: {
            slug: "[String!]!",
            startDateTime: "ISO8601DateTime",
            endDateTime: "ISO8601DateTime",
            batchSize: "Int",
            endCursor: "String",
          },
        },
      },
    },
    CUSTOM: {
      auth: {
        authEndpoint: null,
        tokenEndpoint: null,
        apiEndpoint: null,
        scopes: null,
        grantType: null,
      },
      queries: {
        blank: {
          id: null,
          apiEndpoint: null,
          query: null,
          variables: {},
        },
      },
    },
  })

  
  /** 
   * Initializes a new service with the given options. The id will be used when
   * persisting the authorized token, so ensure it is unique within the
   * scope of the property store.
   * @param {!string} id The identifier for the API service.
   * @param {!ApiAuth} auth The OAuth2 authentication configuration for the API service.
   * @returns {OAuth2Service} The initialized OAuth2 service instance.
   */
  #initService = (
    id,
    auth
  ) => {
    const service = OAuth2.createService(id)
      // Set the endpoint URLs, which are the same for all Google services.
      .setAuthorizationBaseUrl(auth.authEndpoint)
      .setTokenUrl(auth.tokenEndpoint)

      // Set the client ID and secret, from the Google Developers Console.
      .setClientId(auth.clientId)
      .setClientSecret(auth.clientSecret)

      // Set the name of the callback function in the script referenced
      // above that should be invoked to complete the OAuth flow.
      .setCallbackFunction('authCallback')

      // Set the scopes to request (space-separated for Google services).
      .setScope(auth.scopes)

      // Set the grant type expected by the API
      .setGrantType(auth.grantType)

      // Set the property store where authorized tokens should be persisted.
      .setPropertyStore(PropertiesService.getScriptProperties());

    return service;
  }



  /**
   * Creates a new instance of the ApiService class.
   * @param {string} id The identifier for the API service, defaults to "warhorn".
   * @param {!(ApiPreset|ApiAuth)} [config=ApiService.Presets.CUSTOM] The preset configuration to use, defaults to CUSTOM.
   * @param {?ApiAuthPartial} [overrides] Optional additional properties to override the preset configuration.
   */
  constructor(
      id
    , config = ApiService.Presets.CUSTOM
    , overrides = null
  ) {
    this.id = id;
    this.config = config;
    this.auth = config.auth;
    if (overrides) {
      for (const [key, value] of Object.entries(overrides)) {
        if (Array.isArray(value)) {
          this.auth[key] = value.join(" ");
        } else {
          this.auth[key] = value;
        }
      }
    }

    /**
     * Validates the authentication configuration.
     * @param {ApiService} self The instance of the ApiService to validate.
     * @returns {boolean} True if the authentication configuration is valid, false otherwise.
     */
    this.validateAuth = (self) => {
      let valid = true;
      for (const [k, v] of Object.entries(ApiService.Types.API_AUTH)) {
        // ["type", "array", "required", "nullable", "default"]
        const value = self.auth[k];
        if ((v.required && (value === null || value === undefined)) ||
          (!v.nullable && (value === null || value === undefined))
        ) {
          valid = false;
          Logger.log(`Invalid auth configuration: ${k} is required.`);
        } else if ([...value].some((val) => ![...v.type].includes(typeof val))) {
          valid = false;
          Logger.log(`Invalid auth configuration: ${k} must be/include only values of type(s) ${v.type}.`);
        }
      }
      return valid;
    }

    if (!this.validateAuth(this)) {
      throw new Error("Invalid auth configuration.");
    }

    this.service = this.#initService(id, this.auth);

    /**
     * Handles the OAuth2 callback.
     * @param {ApiService} self The instance of the ApiService.
     * @param {!Object} request The callback request object.
     * @returns {HtmlOutput} The HTML output to display to the user.
     */
    this.authCallback = function(self, request) {
      const isAuthorized = self.service.handleCallback(request);
      if (isAuthorized) {
        return HtmlService.createHtmlOutput('Success! You can close this tab.');
      } else {
        return HtmlService.createHtmlOutput('Denied. You can close this tab');
      }
    }

    /**
     * Gets a property value from the service's storage.
     * @param {ApiService} self The instance of the ApiService.
     * @param {!string} property The name of the property to retrieve.
     * @returns {*} The value of the property.
     */
    this.getProperty = (self, property) => {
      const storage = self.service.getStorage();
      if (storage) {
        return storage.getValue(property);
      } else {
        throw new Error("No storage found.");
      }
    }

    /**
     * Sets a property value in the service's storage.
     * @param {ApiService} self The instance of the ApiService.
     * @param {!string} property The name of the property to set.
     * @param {!*} value The value to set for the property.
     * @param {?boolean} [force=false] Whether to forcefully overwrite the property if it already exists.
     */
    this.setProperty = function(self, property, value, force = false) {
      const storage = self.service.getStorage();
      if (storage) {
        const storedValue = storage.getValue(property);
        if (storedValue == value) {
          return;
        } else if (force || !storedValue) {
          storage.setValue(property, value);
          return;
        } else {
          Logger.log("Value exists. Use force flag to overwrite.");
        }
      } else {
        throw new Error("No storage found.");
      }
    }

    /**
     * Sets the origin range for the service.
     * @param {ApiService} self The instance of the ApiService.
     * @param {?Range} range The range to set as the origin. If null, prompts the user to use the active cell.
     */
    this.setOrigin = (self, range = null) => {
      const wb = SpreadsheetApp.getActiveSpreadsheet();
      const nr = wb.getNamedRanges();
      const o = nr?.find((r) => r.getName() === `${self.id}_origin`);
      if (o) {
        if (range) {
          o.setRange(range);
        }
      } else if (range) {
        wb.setNamedRange(`${self.id}_origin`, range);
      } else {
        const ui = SpreadsheetApp.getUi();
        const okc = ui.alert("No origin range provided. Use active cell?", ui.ButtonSet.OK_CANCEL);
        if (okc === ui.Button.OK ) {
          wb.setNamedRange(`${self.id}_origin`, wb.getActiveCell());
        }
      }
    }

    /**
     * Gets the origin range for the service.
     * @param {ApiService} self The instance of the ApiService.
     * @returns {?Range} The origin range, or null if not set.
     */
    this.getOrigin = (self) => {
      const wb = SpreadsheetApp.getActiveSpreadsheet();
      const nr = wb.getNamedRanges();
      return nr?.find((r) => r.getName() === `${self.id}_origin`)?.getRange();
    }

    /**
     * Shows the authorization sidebar for the service.
     * @param {ApiService} self The instance of the ApiService.
     */
    this.showSidebar = function(self) {
      if (!self.service.hasAccess()) {
        var authorizationUrl = self.service.getAuthorizationUrl();
        const callbackUri = Utils.getCallbackUri();
        var template = HtmlService.createTemplate(
            '<a href="<?= authorizationUrl ?>" target="_blank">Authorize</a>. ' +
            'Retry when the authorization is complete.' + 
            "In case you need it, here's your callback URI: <a href='<?= callbackUri ?>'><?= callbackUri ?></a>.");
        template.authorizationUrl = authorizationUrl;
        template.callbackUri = callbackUri;
        var page = template.evaluate();
        SpreadsheetApp.getUi().showSidebar(page);
      } else {
        Logger.log("Access already granted.");
      }
    }

    /**
     * Logs out the service by resetting its state.
     * @param {ApiService} self The instance of the ApiService.
     */
    this.logout = function(self) {
      self.service.reset();
    }
  }
  
  /**
   * Gets the IDs of all services.
   * @returns {Array<string>} An array of service IDs.
   */
  static getServiceIds() {
    return OAuth2.getServiceNames(PropertiesService.getDocumentProperties());
  }
}

/**
 * Represents a query for the API service.
 * @class ApiQuery
 * @typedef {ApiQuery}
 */
class ApiQuery {

  /**
   * enum for the basic query types baked into the service.
   * @readonly
   */
  static QuerySchema = Object.freeze({
    EVENT_SESSIONS: ["eventSlug","startDateTime","endDateTime"]
  });

  /**
   * Creates an instance of Query.
   *
   * @constructor
   * @param {*} options 
   */
  constructor(
    options
  ) {
    this.eventSlug = options.eventSlug;
    this.startDateTime = options.startDateTime;
    this.endDateTime = options.endDateTime;
    this.batchSize = options.batchSize;
    this.endCursor = options.endCursor;
    query = "query ( $slug: [String!]! $startDateTime: ISO8601DateTime $endDateTime: ISO8601DateTime $batchSize: Int $endCursor: String ) { getSessions: eventSessions( events: $slug startsAfter: $startDateTime startsBefore: $endDateTime first: $batchSize after: $endCursor ) { pageInfo { endCursor hasNextPage } sessions: nodes { id slot: slot{ venue { name } } status sessionName: name systemName: scenario { gameSystem{ name } } scenarioName: scenario { name } gmName: gmSignups{ user { name } } language startsAt endsAt maxPlayers playerCount: playerSignupsCount waitlistSize: playerWaitlistEntriesCount vtt: virtualTableTops { productType } vttUrl: virtualTableTops { connectionUrl } sessionUrl: signupUrl linkName: links { text } linkUrl: links { url } players: playerSignups { user { name } } } } }"
    , batchSize = 100
  }


    this.getSessions = function(self) {
      const accessGranted = self.service.hasAccess();
      if (accessGranted) {
        const payload = { 
          "query": self.options.query,
          "variables": {
            slug: self.options.slug,
            startDateTime: self.options.startDateTime,
            endDateTime: self.options.endDateTime,
            batchSize: self.options.batchSize,
            endCursor: null
          } };
        const requestOptions = {
          "method": "POST",
          "payload": JSON.stringify( payload ),
          "headers": { 
            "authorization": 'Bearer ' + self.service.getAccessToken(),
            "content-type": "application/json"
          }
        }
        let hasNextPage = true;
        let objData = [];
        while (hasNextPage) {
          const response = UrlFetchApp.fetch( self.options.apiEndpoint, requestOptions );
          const result = JSON.parse( response.getContentText() );
          result.data.getSessions.sessions.map((r) => objData.push( utils.flatten(r) ) );
          hasNextPage = result.data.getSessions.pageInfo.hasNextPage;
          payload.variables.endCursor = result.data.getSessions.pageInfo.endCursor;
          requestOptions.payload = JSON.stringify( payload );
        }
        objData = objData.sort((a,b) => a["slot.venue.name"].localeCompare(b["slot.venue.name"]));
        const data = parseJSONObject( objData, "/", "noHeaders,allHeaders,noInherit", includeXPath_, defaultTransform_);
        const origin = this.getOrigin(service_name);
        setDataRange(origin,data,true);
      } else {
        this.showSidebar(self.service);
        return;
      }
    }
}
