'use client';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText, CustomEase);
if (typeof window !== 'undefined') {
  // one house curve: quick off the mark, long soft landing
  CustomEase.create('pact', 'M0,0 C0.16,0.84 0.24,1 1,1');
  CustomEase.create('snap', 'M0,0 C0.7,0 0.12,1 1,1');
  ScrollTrigger.config({ ignoreMobileResize: true });
}

export { gsap, ScrollTrigger, SplitText, useGSAP };
