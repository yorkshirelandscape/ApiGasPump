function onOpen(e) { 
  const fnList = [
    , { "name": "Refresh API data", "fn": "makeRequest" }
    , { "name": "Show last updated", "fn": "getLastUpdated" }
  ];
  const scriptMenu = SpreadsheetApp.getUi().createMenu('OPO');
    // .addItem( 'Open sidebar', )
  for ( const func of fnList ) {
    scriptMenu.addItem( func.name, func.fn );
  }    
  scriptMenu.addToUi(); 
}