"use client";
/* eslint-disable @next/next/no-img-element -- Private, locally cached raster images must work offline. */
import {useEffect,useState} from "react";
import {cacheProductPhoto} from "../lib/commerce/product-photo-cache";
import {isPrivateProductPhoto,validProductPhoto} from "../lib/commerce/catalogue";
export function ProductPhoto({product,alt,className}:{product:{id:string;photo_url:string;photo_cache?:string};alt:string;className?:string}){
 const [loaded,setLoaded]=useState<{reference:string;image:string}|null>(null);
 const privatePhoto=isPrivateProductPhoto(product.photo_url);
 useEffect(()=>{let alive=true;const load=()=>{if(privatePhoto)void cacheProductPhoto(product.id,product.photo_url).then(image=>{if(alive&&image)setLoaded({reference:product.photo_url,image});}).catch(()=>{});};load();window.addEventListener("online",load);window.addEventListener("kan-books",load);return()=>{alive=false;window.removeEventListener("online",load);window.removeEventListener("kan-books",load);};},[product.id,product.photo_url,privatePhoto]);
 const image=privatePhoto?(product.photo_cache|| (loaded?.reference===product.photo_url?loaded.image:"")):product.photo_url;
 if(!image||!validProductPhoto(image))return <span className={`${className??""} inline-block bg-navy/5`} role="img" aria-label="Product image not cached"/>;
 return <img src={image} alt={alt} className={className} width={96} height={96}/>;
}
