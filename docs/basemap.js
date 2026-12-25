/* עיצוב מפת הרקע. הנתונים של OpenStreetMap, דרך OpenFreeMap, בלי מפתח ובלי הרשמה */
function basemap(city){
  const hebrew = ["coalesce", ["get", "name:he"], ["get", "name"]];
  const width = (...stops) => ["interpolate", ["exponential", 1.5], ["zoom"], ...stops];
  const road = classes => ["all", ["in", ["get", "class"], ["literal", classes]], ["!=", ["get", "brunnel"], "tunnel"]];
  const src = {source:"osm"};
  const line = {"line-cap":"round", "line-join":"round"};
  const main = ["motorway", "trunk", "primary"], mid = ["secondary", "tertiary"], small = ["minor", "service"];

  return {
    version:8,
    glyphs:"https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources:{
      osm:{type:"vector", url:"https://tiles.openfreemap.org/planet"},
      mask:{type:"geojson", data:city.mask},
      border:{type:"geojson", data:city.border}
    },
    layers:[
      {id:"ground", type:"background", paint:{"background-color":"#F5F4F0"}},
      {id:"wood", ...src, "source-layer":"landcover", type:"fill", filter:["in", ["get", "class"], ["literal", ["wood", "grass"]]],
        paint:{"fill-color":"#DCE6D6", "fill-opacity":.65}},
      {id:"park", ...src, "source-layer":"park", type:"fill", paint:{"fill-color":"#D6E3CF", "fill-opacity":.6}},
      {id:"cemetery", ...src, "source-layer":"landuse", type:"fill", filter:["==", ["get", "class"], "cemetery"], paint:{"fill-color":"#E3E6DD"}},
      {id:"water", ...src, "source-layer":"water", type:"fill", paint:{"fill-color":"#BFD3E0"}},
      {id:"building", ...src, "source-layer":"building", type:"fill", minzoom:14,
        paint:{"fill-color":"#E7E3DA", "fill-outline-color":"#D8D3C7", "fill-opacity":["interpolate", ["linear"], ["zoom"], 14, 0, 15, 1]}},
      {id:"path", ...src, "source-layer":"transportation", type:"line", minzoom:14.5, filter:["==", ["get", "class"], "path"],
        paint:{"line-color":"#CFC9BB", "line-dasharray":[2, 2], "line-width":1}},
      {id:"small-edge", ...src, "source-layer":"transportation", type:"line", minzoom:13, filter:road(small), layout:line,
        paint:{"line-color":"#DEDACF", "line-width":width(13, 1.4, 16, 8, 19, 30)}},
      {id:"mid-edge", ...src, "source-layer":"transportation", type:"line", filter:road(mid), layout:line,
        paint:{"line-color":"#D3CEC1", "line-width":width(11, 1.2, 14, 5.5, 16, 13, 19, 40)}},
      {id:"main-edge", ...src, "source-layer":"transportation", type:"line", filter:road(main), layout:line,
        paint:{"line-color":"#CBBF9C", "line-width":width(10, 1.6, 14, 7.5, 16, 17, 19, 50)}},
      {id:"small", ...src, "source-layer":"transportation", type:"line", minzoom:12, filter:road(small), layout:line,
        paint:{"line-color":"#FFFFFF", "line-width":width(12, .6, 13, 1, 16, 6.4, 19, 27)}},
      {id:"mid", ...src, "source-layer":"transportation", type:"line", filter:road(mid), layout:line,
        paint:{"line-color":"#FFFFFF", "line-width":width(11, .8, 14, 4, 16, 11, 19, 37)}},
      {id:"main", ...src, "source-layer":"transportation", type:"line", filter:road(main), layout:line,
        paint:{"line-color":"#FBF3DA", "line-width":width(10, 1, 14, 5.6, 16, 14.5, 19, 46)}},
      {id:"rail", ...src, "source-layer":"transportation", type:"line", minzoom:12, filter:["in", ["get", "class"], ["literal", ["rail", "transit"]]],
        paint:{"line-color":"#9AA7BA", "line-width":width(12, .8, 16, 2), "line-opacity":.8}},
      {id:"mask", source:"mask", type:"fill", paint:{"fill-color":"#E6E4DD", "fill-opacity":.72}},
      {id:"border-glow", source:"border", type:"line", layout:line, paint:{"line-color":"#D4AF37", "line-width":7, "line-opacity":.16}},
      {id:"border", source:"border", type:"line", layout:line, paint:{"line-color":"#B8942A", "line-width":1.8}},
      {id:"street-name", ...src, "source-layer":"transportation_name", type:"symbol", minzoom:14,
        filter:["!=", ["get", "class"], "path"],
        layout:{"symbol-placement":"line", "text-field":hebrew, "text-font":["Noto Sans Regular"], "symbol-spacing":320,
          "text-size":["interpolate", ["linear"], ["zoom"], 14, 10.5, 17, 13.5]},
        paint:{"text-color":"#6B7080", "text-halo-color":"#FFFFFF", "text-halo-width":1.4}},
      {id:"area-name", ...src, "source-layer":"place", type:"symbol", minzoom:11.8, maxzoom:15.5,
        filter:["in", ["get", "class"], ["literal", ["suburb", "quarter", "neighbourhood"]]],
        layout:{"text-field":hebrew, "text-font":["Noto Sans Bold"], "text-max-width":7, "text-padding":14,
          "text-size":["interpolate", ["linear"], ["zoom"], 12, 11, 15, 14.5]},
        paint:{"text-color":"#7D879B", "text-halo-color":"#F5F4F0", "text-halo-width":1.6}}
    ]
  };
}
