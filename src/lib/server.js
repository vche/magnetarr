import * as browser from 'webextension-polyfill';

export const CliArrTypes = {
    Sonarr: "sonarr",
	Radarr: "radarr",
	Holyarrs: "holyarrs",
}

export const ItemTypes = {
    Unknown: null,
	Movie: "movie",
	Serie: "serie",
}

export class Item {
    constructor(itemtype=ItemTypes.Unknown, imdbid=null, tvdbid=null, itemslug = null, exists = null, properties = {}, provider=null, server=null)
    {
        this.provider = provider;
        this.server = server;

        this.itemtype = itemtype;
        this.itemslug = itemslug;
        this.properties = properties;
        this.exists = exists;
        this.tvdbid = tvdbid;
        this.imdbid = imdbid;
    }

        getYear() {
        if (this.properties) return this.properties.year;
    }

    getOverview() {
        if (this.properties) return this.properties.overview;
    }

    getTitle() {
        if (this.properties) {
            if (this.properties.name) {
                return this.properties.name;
            }
            else if (this.properties.title) {
                return this.properties.title;
            }
        }
    }

    getPosterUrl() {
        if (this.properties) {
            if (this.properties.poster) {
                return this.properties.poster;
            }
            else if (this.properties.images) {
                for (var i = 0; i < this.properties.images.length; i++) {
                    if (this.properties.images[i].coverType === "poster") {
                        return this.properties.images[i].remoteUrl;
                    }
                }
            }
        }
    }
}

export class Server {
	constructor (name, default_port=0, supported_types =[]) {
		this.name = name;
        this.default_port = default_port;
        this.supported_types = supported_types;
        this.setConfig();
	}

    // Configure server from config dictionary
    setConfig(server_settings = null) {
        // Create empty config if neede
        if (server_settings == null) server_settings = {configuration: {auth: {}}, preferences: {}};
        else {
            if (server_settings.configuration === undefined) server_settings["configuration"] = {auth: {}};
            else if (server_settings.configuration.auth === undefined) server_settings.configuration["auth"] = {};
            if (server_settings.preferences === undefined) server_settings["preferences"] = {};
        }

        // Set properties or use default
        this.enabled = server_settings.enabled || false;

        // Set server configuration
        this.host = server_settings.configuration.host || "http://127.0.0.1";
        this.port = server_settings.configuration.port || this.default_port;
        this.apikey = server_settings.configuration.apikey || "" ;
        this.user = server_settings.configuration.auth.user || "" ;
        this.password = server_settings.configuration.auth.password || "" ;

        // Set server preferences
        this.monitored = server_settings.preferences.monitored || true ;
        this.profileid = server_settings.preferences.qualityProfileId || "" ;
        this.auxinfo = server_settings.preferences.auxInfo || "";
        // reset settings in case it's not a dict, to be backward compliant
        if (server_settings.preferences.folder && server_settings.preferences.folder.constructor != Object) server_settings.preferences.folder = null;
        this.folder = server_settings.preferences.folder || {"movie": "", "serie": ""};
        this.profiles = [];
        this.folders = [];
    }

    getDefaultFolder(itemtype) {
        return this.folder[itemtype] || "";
    }
    setDefaultFolder(itemtype, folder) {
        this.folder[itemtype] = folder;
    }

    getSupportedTypes() {
        return this.supported_types;
    }

    getFoldersList(itemtype) {
        return this.folders;
    }

    getProfileList(itemtype) {
        return this.profiles;
    }

    // Get the server config dictionary
    getConfig() {
	    return {
		    "enabled": this.enabled,
            "configuration": {
                "host": this.host,
                "port": this.port,
                "apikey": this.apikey,
                "auth": {
                    "user": this.user,
                    "pass": this.password,
                }
            },
		    "preferences": {
			    "monitored": this.monitored,
			    "qualityProfileId": this.profileid,
			    "auxInfo": this.auxinfo, // min availability for movies, series type for series
			    "folder": this.folder,
            },
        }
    }

    // Load the config from the extension storage
    async loadConfig(loadProfiles=false, loadFolders=false) {
        const wanted = {}
        wanted[this.name] = this.getConfig()
        const items = await browser.storage.sync.get(wanted);

        this.setConfig(items[this.name]);
        console.debug(`Loaded ${this.name} config: ${JSON.stringify(this.getConfig())}`);

        // Only loads dynamic info if server is enabled
        if (this.enabled) {
            if (loadProfiles) { this.profiles = await this.getProfiles(); }
            if (loadFolders) { this.folders = await this.getFolders(); }
        }

        return items;
    }

    // Save config to the extension storage
    async saveConfig() {
        const wanted = {}
        wanted[this.name] = this.getConfig()
        console.debug(`Saved ${this.name} config: ${JSON.stringify(this.getConfig())}`);
        await browser.storage.sync.set(wanted);
    }

    // Build the server url
    getUrl() {
		var regex = new RegExp("https{0,1}:\/\/");

		if (!regex.exec(this.host)) {
			this.host = "http://" + this.host;
		}
		if (this.port === "") {
			return this.host;
		} else {
			return this.host + ":" + this.port;
		}
	}

    async get(endpoint, data=null, params=null) { return await this.request("get", endpoint, data, params); }
    async post(endpoint, data=null, params=null) { return await this.request("post", endpoint, data, params); }
    async request(method, endpoint, data=null, params=null) {
        try {
            // Build URL
			var url = this.getUrl() + endpoint;
            if (params) {
			    url = url + "?" + params;
            }

            // Build headers
            const headers = {"X-Api-Key": this.apikey, 'Content-Type': 'application/json'};
			if (this.user && this.password) {
                headers["Authorization"] = "Basic " + btoa(this.user + ":" + this.password);
            }

            // Build data
            var body = data;
            if ((data != null) && (typeof data !== "string")) {
                body = JSON.stringify(data);
            }

            console.debug("Request " + method + " url: " + url + " headers: " + JSON.stringify(headers) + " body: " + body);
            const res = await fetch(url, { method: method, body: body, headers: headers });

            if (res.status >= 400) throw new Error(`${res.status} (${res.statusText})`)
            data = await res.json();
            console.debug(`Request to ${url}: ${res.status}`); console.log(data);

            return data;
        } catch (error) {
            console.log(`Error querying endpoint ${url}: ${error}`);
            throw error;
        }
    }

    getLogo(size="48") {
        return `/img/${this.name}/${this.name}-${size}.png`;
    }

    // Check if an item exists based on its id and/or slug, returns its slug or null
    async itemExists(item, itemlist=null) {
        if (itemlist == null) itemlist = await this.getItemList();
        for (var i = 0; i < itemlist.length; i++) {
            const elt = itemlist[i];
            if ((item && this.checkItemId(item, elt)) || (item.itemslug && item.itemslug === elt.titleSlug)) {
                return true;
            }
        }
        return false;
    }

    // Look for an item based on info provided (id and/or slug), fetch and fill other info (exists, properties)
    async getItemInfo(item) {
        var itemsFound = [];
        // Get the whole list of items in the server library
        const itemlist = await this.getItemList();

        // Query for item info via the server
        const results = await this.lookupItem(item);

        // Build a list of all results, verifying if they exist in the library
        for (var i = 0; i < results.length; i++) {
            var newitem = new Item(
                item.itemtype,
                results[i].imdbId,
                results[i].tvdbId,
                results[i].titleSlug,
                null,
                results[i],
                item.provider,
                item.server
            );
            newitem.exists = await this.itemExists(newitem, itemlist);
            itemsFound.push(newitem);
        }

        console.debug("Matches found: " + itemsFound.length)
        console.debug(itemsFound)
        return itemsFound;
    }

    async getProfiles() {
        const result = await this.get(this.getProfileUrlPath());
        return result;
    }

    async getFolders() {
        const result = await this.get(this.getFolderUrlPath());
        const folders = []
        for (let i = 0; i < result.length; i++) {
            folders.push({"name": result[i].path, "id": result[i].path})
        }
        return folders;
    }

    getAuxInfoValues() { return []; }
    getItemUrl(item) { return this.getUrl() + this.getItemPath(item) }
    checkImdbId(item, elt) { return ((item.imdbid) && (item.imdbid === elt.imdbId)); }
    checkTvdbId(item, elt) { return ((item.tvdbid && elt.tvdbId) && (item.tvdbid === elt.tvdbId.toString())); }
    checkItemId(item, elt) { return (this.checkTvdbId(item, elt) || this.checkImdbId(item, elt)); }

    getItemPath(item={}) { return "/item" + ((item) ? `/${item.itemslug}` : ""); }
    getProfileUrlPath() { return "/profiles";}
    getFolderUrlPath() { return "/folders";}
    buildItemDict(item) { return {}; }
    async getItemList() { return await this.get(this.getItemPath()); }
    async lookupItem(item) { return {}; }
    async addItem(item) {
        const newItem = this.buildItemDict(item);
        await this.post(this.getItemPath(), newItem);
    }
}

export class Holyarrs extends Server {
	constructor () {
        super(CliArrTypes.Holyarrs, 6262, [ItemTypes.Movie, ItemTypes.Serie])
    }

    async test() {
        const testurl = "/api/v1/health";
        const data = await this.get(testurl);
    }

    // map itemtype to a holyarrs kind
    getItemTypeKind(itemtype, defaultval=null) {
        if (itemtype === ItemTypes.Movie) {
            return "movie";
        }
        else if (itemtype === ItemTypes.Serie) {
            return "show";
        }
        else {
            return defaultval;
        }
    }

    // map a holyarrs kind to an item type
    getKindItemType(kind, defaultval=null) {
        if (kind === "movie") {
            return ItemTypes.Movie;
        }
        else if (kind === "show") {
            return ItemTypes.Serie;
        }
        else {
            return defaultval;
        }
    }

    getItemUrl(item) { return this.getUrl() + "/library" + ((item) ? `/${item.itemslug}` : "") }
    getItemPath(item=null) { return "/api/v1/titles" + ((item) ? `/${item.itemslug}` : ""); }
    getProfileUrlPath() { return "/api/v1/pick-rules";}
    getFolderUrlPath() { return "/api/v1/library-folders"; }
    getLookupKeys(itemtype) {return itemtype == ItemTypes.Serie ? ["shows", "shows"]: ["titles", "movies"]}

    getFoldersList(itemtype) {
        return this.folders.filter(f=> {return f.kind === this.getItemTypeKind(itemtype, f.kind)})
    }

    getProfileList(itemtype) {
        console.log(this.profiles)
        return this.profiles.filter(f=> {return f.kinds && f.kinds.includes(this.getItemTypeKind(itemtype, f.kinds[0]))})
    }

    async getProfiles() {
        const result = await super.getProfiles();
        return result.pick_rules
    }

    async getFolders() {
        //{"id":1,"path":"/tv","kind":"show","label":"tv","default_pick_rules_id":null,
        // "free_space":3667044175872,"health":"ok","health_reason":"",
        // "health_checked_at":"2026-11-30T04:55:14.086950789Z",
        // "copies_expected":false,"new_title_tags":[],
        // "only_tagged_sources":false,"new_title_audio":[],"look_only":false,"flat":false}
        //id name:path
        //build per kind.
        const result = await this.get(this.getFolderUrlPath());
        return result.library_folders.map(f=> ({id: f.id, name: f.path, kind: f.kind}));
    }

    getAuxInfoValues() {
        // TODO: {"release_gate":"released","gate_delay_days":0,"bulk_search_respects_gate":true}
        // const result = await this.get("/api/v1/settings/release-gate");
        return [
            {name: "Released", id: "released"},
          ];
    }

    // Look for an item based on info provided (id and/or slug), fetch and fill other info (exists, properties)
    async getItemInfo(item) {
        var itemsFound = [];

        // Query for item info via the server
        const results = await this.lookupItem(item);
        console.log(results);

        // Build a list of all results, verifying if they exist in the library
        for (var i = 0; i < results.length; i++) {
            var newitem = new Item(
                item.itemtype,
                results[i].ids.imdb,
                results[i].ids.tvdb,
                // results[i].ids.tmdb,
                results[i].title_id,
                results[i].title_id?true:false,
                results[i],
                item.provider,
                item.server
            );
            itemsFound.push(newitem);
        }

        console.debug("Matches found: " + itemsFound.length)
        console.debug(itemsFound)
        return itemsFound;
    }

    buildItemDict(item) {
        return {
            "id": item.imdbid ? `imdb:${item.imdbid}` : item.tvdbid ? `tvdb:${item.tvdbid}` : '',
            "follow": item.server.monitored,
            "library_folder_id": parseInt(item.server.getDefaultFolder(item.itemtype)),
            "pick_rules_id": parseInt(item.server.profileid),
            "release_gate": item.server.auxinfo,
            "keep_up_to_date":true,
            "search_on_add": true,
            "more_versions": [],
            "tags": []
        };
    }
    buildLookupTerm(item) {
      // Also supports now tmdb as well + apis /lookup/imdb /lookup/tmdb
        if (item.imdbid) return "imdb%3A" + item.imdbid;
        if (item.tmdbid) return "tmdb%3A" + item.tmdbId;
        if (item.tvdbid) return "tvdb%3A" + item.tvdbid;

        // when using item slug, we'll get several results in lookup
        if (item.itemslug) return encodeURI(item.itemslug);
        return null;
    }
    async lookupItem(item) {
        const [apiKey, resKey] = this.getLookupKeys(item.itemtype);
        const result = await this.get(`/api/v1/${apiKey}/lookup`, null, "term=" + this.buildLookupTerm(item));
        return result[resKey];
    }
    async addItem(item) {
        const newItem = this.buildItemDict(item);
        const [apiKey, resKey] = this.getLookupKeys(item.itemtype);
        await this.post(`/api/v1/${apiKey}`, newItem);
    }
}

export class Radarr extends Server {
	constructor () {
        super(CliArrTypes.Radarr, 7878, [ItemTypes.Movie])
    }

    async test() {
        const testurl = "/api/v3/system/status";
        const data = await this.get(testurl);
        console.log(`Detected ${data.appName} ${data.version}`);
    }

    getItemUrl(item) { return this.getUrl() + "/movie" + ((item) ? `/${item.itemslug}` : "") }
    getItemPath(item=null) { return "/api/v3/movie" + ((item) ? `/${item.itemslug}` : ""); }
    getProfileUrlPath() { return "/api/v3/qualityProfile";}
    getFolderUrlPath() { return "/api/v3/rootfolder";}
    getAuxInfoValues() {
        return [
            {name: "Announced", id: "announced"},
            {name: "In Cinemas", id: "inCinemas"},
            {name: "Physical/Web", id: "released"},
            {name: "Pre DB/Web", id: "preDB"}
          ];
    }
    buildItemDict(item) {
        return {
            "title": item.properties.title,
            "year": item.properties.year,
            "qualityProfileId": parseInt(item.server.profileid),
            "titleSlug": item.properties.titleSlug,
            "images": item.properties.images,
            "tmdbid": item.properties.tmdbId,
            "imdbId": item.properties.imdbId,
            "rootFolderPath": item.server.getDefaultFolder(item.itemtype),
            "monitored": item.server.monitored,
            "minimumAvailability": item.server.auxinfo,
            "addOptions": {
                "searchForMovie": true
            }
        };
    }
    buildLookupTerm(item) {
      // Also supports now tmdb as well + apis /lookup/imdb /lookup/tmdb
        if (item.imdbid) return "imdb%3A%20" + item.imdbid;
        if (item.tmdbid) return "tmdb%3A%20" + item.tmdbId;
        if (item.itemslug) return encodeURI(item.itemslug);
        return null;
    }
    async lookupItem(item) {
        return await this.get(this.getItemPath() + "/lookup", null, "term=" + this.buildLookupTerm(item));
    }
}

export class Sonarr extends Server {
	constructor () {
        super(CliArrTypes.Sonarr, 8989, [ItemTypes.Serie])
    }

    async test() {
        const testurl = "/api/v3/system/status";
        const data = await this.get(testurl);
        console.log(`Detected ${data.appName} ${data.version}`);
    }

    getItemUrl(item) { return this.getUrl() + "/series" + ((item) ? `/${item.itemslug}` : "") }
    getItemPath(item) { return "/api/v3/series" + ((item) ? `/${item.itemslug}` : ""); }
    getProfileUrlPath() { return "/api/v3/qualityProfile";}
    getFolderUrlPath() { return "/api/v3/rootfolder";}
    getAuxInfoValues() {
        return [{name: "Standard", id: "standard"}, {name: "Daily", id: "daily"}, {name: "Anime", id: "anime"}];
    }
    buildItemDict(item) {
        return {
            "title": item.properties.title,
            "year": item.properties.year,
            "qualityProfileId": parseInt(item.server.profileid),
            "seriesType": item.server.auxinfo,
            "titleSlug": item.properties.titleSlug,
            "images": item.properties.images,
            "tvdbId": item.properties.tvdbId,
            "rootFolderPath": item.server.getDefaultFolder(item.itemtype),
            "monitored": item.server.monitored,
            "addOptions": {
                "ignoreEpisodesWithFiles": false,
                "ignoreEpisodesWithoutFiles": false,
                "searchForMissingEpisodes": true
            }
        };
    }
    buildLookupTerm(item) {
        // Also supports now tmdb as well + apis /lookup/imdb /lookup/tmdb
        if (item.tvdbid) return "tvdb%3A%20" + item.tvdbid;
        if (item.imdbid) return "imdb%3A%20" + item.imdbid;
        if (item.itemslug) return encodeURI(item.itemslug);
        return null;
    }
    async lookupItem(item) {
        return await this.get(this.getItemPath() + "/lookup", null, "term=" + this.buildLookupTerm(item));
    }
}


// lookupItemByTitleYear(title, year)
    // async lookupMovieByTitleYear(title, year) {
	// 	var self = this;
	// 	var searchString = title + " " + year;
	// 	searchString = encodeURI(searchString);
	// 	// antipattern: resolve acts as reject and vice versa
	// 	return new Promise(async function(resolve, reject) {
	// 		if (title === "") {
	// 			resolve();
	// 		} else {
	// 			var lookup = await self.get("/api/v3/movie/lookup", "term=" + searchString)
	// 			var existingSlug = await self.isExistingMovieByTitleSlug(lookup.text[0].titleSlug)
	// 			if (lookup) {
	// 				reject({"type": "movie", "movie": lookup, "existingSlug": existingSlug});
	// 			} else {
	// 				resolve(error);
	// 			}
	// 		};
	// 	});
	// }
	// async lookupSeriesByTitleYear(title, year) {
	// 	var self = this;
	// 	var searchString = title + " " + year;
	// 	searchString = encodeURI(searchString);
	// 	// antipattern: resolve acts as reject and vice versa
	// 	return new Promise(async function(resolve, reject) {
	// 		if (title === "") {
	// 			resolve();
	// 		} else {
	// 			var lookup = await self.get("/api/v3/series/lookup", "term=" + searchString)
	// 			var existingSlug = await self.isExistingSeriesByTitleSlug(lookup.text[0].titleSlug)
	// 			if (lookup) {
	// 				reject({"type": "series", "series": lookup, "existingSlug": existingSlug});
	// 			} else {
	// 				resolve(error);
	// 			}
	// 		};
	// 	});
	// }

const ItemHandler = {};
const ServerList = {};
ServerList[CliArrTypes.Radarr] = new Radarr();
ServerList[CliArrTypes.Sonarr] = new Sonarr();
ServerList[CliArrTypes.Holyarrs] = new Holyarrs();

// Initialize handlers
for (const name in ServerList) {
    const server = ServerList[name];
    server.loadConfig(true, true).then(() => {
        if (server.enabled) {
            registerServer(server);
        }
    })
}

// Get the server of the specified kind
export function getServer(serverkind) {
    return ServerList[serverkind];
}

// Register a server for all its supported types
export function registerServer(server) {
    server.getSupportedTypes().forEach((itemtype) => setServerForType(itemtype, server));
}

// Set the server to use for this item type, and deregister old ones
export function setServerForType(itemtype, server) {
    const old_server = ItemHandler[itemtype];
    if (old_server) {
        old_server.enabled = false;
        old_server.saveConfig().then()
        console.log(`Server ${old_server.name} disabled and deregistered for for ${itemtype}`)
    }
    ItemHandler[itemtype] = server;
    console.log(`Server ${server.name} registered for ${itemtype}`)
}

// Find a provider matching this item type
export function getServerForType(itemtype) {
    return ItemHandler[itemtype];
}
