import {MAX_PHOTO_LENGTH} from "./catalogue";
/** Decode locally, strip metadata and retain one bounded raster thumbnail offline. */
export async function prepareProductPhoto(file:File):Promise<string>{
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>8*1024*1024)throw new Error("Choose a JPEG, PNG or WebP image up to 8 MB");
 const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const signature=file.type==="image/jpeg"?header[0]===255&&header[1]===216&&header[2]===255:file.type==="image/png"?[137,80,78,71,13,10,26,10].every((byte,index)=>header[index]===byte):String.fromCharCode(...Array.from(header.slice(0,4)))==="RIFF"&&String.fromCharCode(...Array.from(header.slice(8,12)))==="WEBP";
 if(!signature)throw new Error("Choose a genuine JPEG, PNG or WebP image");
 const source=URL.createObjectURL(file);
 try{
  const image=new Image();image.src=source;await image.decode();
  if(!image.width||!image.height||image.width*image.height>25000000)throw new Error("Choose an image smaller than 25 megapixels");
  for(const size of [512,320,192]){
   const ratio=Math.min(1,size/Math.max(image.width,image.height));const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
   const context=canvas.getContext("2d");if(!context)throw new Error("Image processing is unavailable in this browser");context.fillStyle="#ffffff";context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
   const result=canvas.toDataURL("image/jpeg",0.76);if(result.length<=MAX_PHOTO_LENGTH)return result;
  }
  throw new Error("This image is too large. Choose a simpler product photo");
 }finally{URL.revokeObjectURL(source);}
}
